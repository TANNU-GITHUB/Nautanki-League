import type { LiveMessage, LiveTurnPlayerScore, LiveTurnResult, Room } from "../types/game.js";

/** Messages matching at least this percentage of the secret prompt stay private to their sender. */
export const PRIVATE_MATCH_THRESHOLD = 50;
export const LIVE_TURN_DURATION_MS = 45_000;
export const MAX_SPEED_BONUS_POINTS = 50;
export const PERFORMER_POINTS_RATIO = 0.5;

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "like", "very", "and", "or",
  "to", "of", "on", "in", "with", "trying", "act", "acting", "out", "someone", "something", "your"
]);

export function normalizedPhrase(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

export function normalizedWords(value: string): string[] {
  return normalizedPhrase(value)
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

export function localSimilarity(target: string, guess: string): number {
  const targetNorm = normalizedPhrase(target);
  const guessNorm = normalizedPhrase(guess);
  if (!targetNorm || !guessNorm) return 0;
  if (targetNorm === guessNorm) return 100;

  const targetWords = new Set(normalizedWords(target));
  const guessWords = new Set(normalizedWords(guess));
  if (!guessWords.size || !targetWords.size) return 0;

  const overlap = [...guessWords].filter((word) => targetWords.has(word)).length;
  if (overlap === 0) return 0;

  const precision = overlap / guessWords.size;
  const recall = overlap / targetWords.size;
  const f1 = (2 * precision * recall) / (precision + recall);
  const contains = guessNorm.length >= 4 && (targetNorm.includes(guessNorm) || guessNorm.includes(targetNorm));
  return Math.round(Math.min(1, f1 + (contains ? 0.12 : 0)) * 100);
}

export function localPromptMatch(prompt: { title: string; prompt: string }, guess: string): number {
  return Math.max(
    localSimilarity(prompt.title, guess),
    localSimilarity(`${prompt.title} ${prompt.prompt}`, guess)
  );
}

export function isPrivateMatch(matchScore: number | undefined): boolean {
  return typeof matchScore === "number" && Number.isFinite(matchScore) && matchScore >= PRIVATE_MATCH_THRESHOLD;
}

export function sanitizeTurnResultForViewer(result: LiveTurnResult, viewerPlayerId: string): LiveTurnResult {
  const hideWinningGuess = isPrivateMatch(result.matchScore) && result.winnerId !== viewerPlayerId;
  const scores = result.scores?.map((entry) => {
    if (entry.role === "guesser" && isPrivateMatch(entry.matchScore) && entry.playerId !== viewerPlayerId) {
      return { ...entry, bestGuess: null };
    }
    return entry;
  });
  return {
    ...result,
    winningGuess: hideWinningGuess ? null : result.winningGuess,
    ...(scores ? { scores } : {})
  };
}

export function sanitizeRoomForViewer(room: Room, viewerPlayerId: string): Room {
  const isResolved = Boolean(room.turnResolvedAt);
  const liveMessages = (room.liveMessages ?? [])
    .filter((message) => {
      const hidden = Boolean(message.hiddenFromOthers) || isPrivateMatch(message.matchScore);
      return !hidden || message.playerId === viewerPlayerId;
    })
    .map((message) => {
      if (isResolved) return message;
      // Never leak numeric match scores while a turn is still active.
      const { matchScore: _matchScore, judgedBy: _judgedBy, pointsAwarded: _pointsAwarded, isBestGuess: _isBestGuess, ...publicFields } = message;
      return publicFields;
    });

  return {
    ...room,
    liveMessages,
    lastTurnResult: room.lastTurnResult ? sanitizeTurnResultForViewer(room.lastTurnResult, viewerPlayerId) : null,
    turnHistory: (room.turnHistory ?? []).map((entry) => sanitizeTurnResultForViewer(entry, viewerPlayerId))
  };
}

export function calculateTurnScoring(
  room: Room,
  rawMessages: LiveMessage[],
  performerId: string
): {
  messages: LiveMessage[];
  scores: LiveTurnPlayerScore[];
  liveScores: Record<string, number>;
  winnerMessage: LiveMessage | undefined;
} {
  const turnEndsAt = room.turnEndsAt ?? Date.now();
  const bestGuessByPlayer = new Map<string, LiveMessage>();

  for (const message of rawMessages) {
    if (message.kind !== "guess" || message.playerId === performerId) continue;
    const score = Math.max(0, Math.min(100, Math.round(message.matchScore ?? 0)));
    const existing = bestGuessByPlayer.get(message.playerId);
    const existingScore = Math.max(0, Math.min(100, Math.round(existing?.matchScore ?? 0)));
    if (
      !existing
      || score > existingScore
      || (score === existingScore && message.createdAt < existing.createdAt)
    ) {
      bestGuessByPlayer.set(message.playerId, message);
    }
  }

  const bestGuessIds = new Set<string>();
  const bestPointsByMessageId = new Map<string, number>();
  const scores: LiveTurnPlayerScore[] = [];
  const liveScores: Record<string, number> = { ...(room.liveScores ?? {}) };
  let sumOfBestMatches = 0;
  let winnerMessage: LiveMessage | undefined;

  for (const [playerId, guess] of bestGuessByPlayer.entries()) {
    const matchScore = Math.max(0, Math.min(100, Math.round(guess.matchScore ?? 0)));
    const remainingMs = Math.max(0, Math.min(LIVE_TURN_DURATION_MS, turnEndsAt - guess.createdAt));
    const timeRatio = remainingMs / LIVE_TURN_DURATION_MS;
    const basePoints = matchScore;
    const speedBonus = matchScore >= PRIVATE_MATCH_THRESHOLD
      ? Math.round((matchScore / 100) * MAX_SPEED_BONUS_POINTS * timeRatio)
      : 0;
    const points = basePoints + speedBonus;
    const player = room.players.find((item) => item.id === playerId);

    bestGuessIds.add(guess.id);
    bestPointsByMessageId.set(guess.id, points);
    sumOfBestMatches += matchScore;

    if (points > 0) {
      liveScores[playerId] = (liveScores[playerId] ?? 0) + points;
    }

    scores.push({
      playerId,
      displayName: player?.displayName ?? guess.displayName,
      role: "guesser",
      bestGuess: guess.text,
      matchScore,
      basePoints,
      speedBonus,
      points
    });

    if (
      matchScore > 0
      && (
        !winnerMessage
        || matchScore > Math.round(winnerMessage.matchScore ?? 0)
        || (matchScore === Math.round(winnerMessage.matchScore ?? 0) && guess.createdAt < winnerMessage.createdAt)
      )
    ) {
      winnerMessage = guess;
    }
  }

  const activeGuesserCount = Math.max(1, room.activePlayerIds.filter((id) => id !== performerId).length);
  const performerPoints = sumOfBestMatches > 0
    ? Math.round((sumOfBestMatches / activeGuesserCount) * PERFORMER_POINTS_RATIO)
    : 0;
  const performer = room.players.find((item) => item.id === performerId);

  if (performer && performerPoints > 0) {
    liveScores[performerId] = (liveScores[performerId] ?? 0) + performerPoints;
    scores.push({
      playerId: performerId,
      displayName: performer.displayName,
      role: "performer",
      bestGuess: null,
      matchScore: Math.round(sumOfBestMatches / activeGuesserCount),
      basePoints: performerPoints,
      speedBonus: 0,
      points: performerPoints
    });
  }

  scores.sort((a, b) => b.points - a.points || b.matchScore - a.matchScore);

  const messages: LiveMessage[] = rawMessages.map((message) => {
    const hasScore = typeof message.matchScore === "number";
    const roundedScore = hasScore ? Math.max(0, Math.min(100, Math.round(message.matchScore!))) : undefined;
    const hiddenFromOthers = Boolean(message.hiddenFromOthers) || isPrivateMatch(roundedScore);
    return {
      ...message,
      ...(hasScore ? { matchScore: roundedScore } : {}),
      ...(hiddenFromOthers ? { hiddenFromOthers: true } : {}),
      ...(bestGuessIds.has(message.id)
        ? { isBestGuess: true, pointsAwarded: bestPointsByMessageId.get(message.id) ?? 0 }
        : {})
    };
  });

  return { messages, scores, liveScores, winnerMessage };
}
