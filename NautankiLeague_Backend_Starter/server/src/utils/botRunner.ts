import { randomUUID } from "node:crypto";
import { GameRoom } from "../models/GameRoom.js";
import type { LiveMessage, Room } from "../types/game.js";
import { isPrivateMatch, LIVE_TURN_DURATION_MS, localPromptMatch, normalizedWords, sanitizeRoomForViewer } from "./liveGame.js";
import { buildWordMask, sanitizeBotClue } from "./prompts.js";

export type SocketEmitter = { to: (roomName: string) => { emit: (event: string, payload: unknown) => void } } | undefined;

const activeRoomTimers = new Map<string, NodeJS.Timeout[]>();

export function cancelBotTurnTimers(roomCode: string): void {
  const timers = activeRoomTimers.get(roomCode);
  if (!timers) return;
  for (const timer of timers) clearTimeout(timer);
  activeRoomTimers.delete(roomCode);
}

export function registerRoomTimer(roomCode: string, timer: NodeJS.Timeout): void {
  const existing = activeRoomTimers.get(roomCode) ?? [];
  existing.push(timer);
  activeRoomTimers.set(roomCode, existing);
}

function emitSanitizedRoom(io: SocketEmitter, room: Room): void {
  if (!io) return;
  for (const player of room.players) {
    if (player.isDemo) continue;
    io.to(`player:${player.id}`).emit("room:updated", sanitizeRoomForViewer(room, player.id));
  }
}

function pickBotWarmGuess(title: string, wrongGuesses: string[], usedTexts: Set<string>, botIndex: number): string {
  const words = normalizedWords(title);
  // 55% chance on second guess to land a partial keyword/phrase match so bots feel smart and score fairly.
  const shouldBeWarm = Math.random() < 0.55;
  if (shouldBeWarm && words.length > 0) {
    if (words.length >= 2 && Math.random() < 0.35) {
      const candidate = words.slice(0, 2).join(" ");
      if (!usedTexts.has(candidate.toLowerCase())) return candidate;
    }
    const word = words[botIndex % words.length] ?? words[0]!;
    if (!usedTexts.has(word.toLowerCase())) return word;
  }
  const unusedWrong = wrongGuesses.filter((guess) => !usedTexts.has(guess.toLowerCase()));
  if (unusedWrong.length) return unusedWrong[Math.floor(Math.random() * unusedWrong.length)]!;
  return wrongGuesses[botIndex % Math.max(1, wrongGuesses.length)] ?? "hmm wild guess";
}

async function submitBotGuess(io: SocketEmitter, roomCode: string, expectedTurn: number, botId: string, text: string): Promise<void> {
  try {
    const doc = await GameRoom.findOne({ code: roomCode }).lean();
    if (!doc) return;
    const room = doc.room as Room;
    if (room.status !== "playing" || room.turnNumber !== expectedTurn || room.turnResolvedAt || !room.turnEndsAt || Date.now() >= room.turnEndsAt) return;
    const performerId = room.activePlayerIds[room.currentPlayerIndex];
    if (botId === performerId) return;
    const bot = room.players.find((player) => player.id === botId && player.isDemo);
    if (!bot) return;
    const existingBotGuesses = (room.liveMessages ?? []).filter((m) => m.playerId === botId && m.kind === "guess").length;
    if (existingBotGuesses >= 5) return;

    const privatePrompt = String(doc.privatePrompt ?? "");
    if (!privatePrompt) return;
    const parsedPrompt = JSON.parse(privatePrompt) as { title: string; prompt: string };
    const matchScore = localPromptMatch(parsedPrompt, text);
    const message: LiveMessage = {
      id: `message_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
      playerId: bot.id,
      displayName: bot.displayName,
      kind: "guess",
      text,
      createdAt: Date.now(),
      matchScore,
      judgedBy: "local",
      ...(isPrivateMatch(matchScore) ? { hiddenFromOthers: true } : {})
    };

    const saved = await GameRoom.updateOne(
      {
        _id: doc._id,
        "room.status": "playing",
        "room.turnNumber": expectedTurn,
        "room.turnResolvedAt": null,
        "room.turnEndsAt": { $gt: Date.now() }
      },
      { $push: { "room.liveMessages": message } }
    );
    if (saved.modifiedCount !== 1) return;

    const latest = await GameRoom.findById(doc._id).lean();
    if (latest) emitSanitizedRoom(io, latest.room as Room);
  } catch (error) {
    console.warn("[bots] Failed to submit bot guess:", error instanceof Error ? error.message : error);
  }
}

async function revealNextLetterStep(io: SocketEmitter, roomCode: string, expectedTurn: number, revealCount: number): Promise<void> {
  try {
    const doc = await GameRoom.findOne({ code: roomCode }).lean();
    if (!doc) return;
    const room = doc.room as Room;
    if (room.status !== "playing" || room.turnNumber !== expectedTurn || room.turnResolvedAt || !room.turnEndsAt || Date.now() >= room.turnEndsAt) return;
    const privatePrompt = String(doc.privatePrompt ?? "");
    if (!privatePrompt) return;
    const parsed = JSON.parse(privatePrompt) as { title: string; prompt: string; hint: string; botClue?: string; revealOrder?: number[] };
    const nextMask = buildWordMask(parsed.title, revealCount, parsed.revealOrder);
    const performerId = room.activePlayerIds[room.currentPlayerIndex];
    const performer = room.players.find((player) => player.id === performerId);

    const revealedHint = revealCount >= 1 ? sanitizeBotClue(parsed.hint, parsed.title) : "";
    const updateSet: Record<string, unknown> = {
      "room.challenge.wordMask": nextMask,
      ...(revealedHint ? { "room.challenge.hint": revealedHint } : {})
    };
    if (performer?.isDemo) {
      updateSet["room.botClue"] = {
        text: parsed.botClue || sanitizeBotClue(parsed.prompt, parsed.title),
        ...(revealedHint ? { hint: revealedHint } : {}),
        maskLevel: revealCount
      };
    }

    const saved = await GameRoom.updateOne(
      {
        _id: doc._id,
        "room.status": "playing",
        "room.turnNumber": expectedTurn,
        "room.turnResolvedAt": null,
        "room.turnEndsAt": { $gt: Date.now() }
      },
      { $set: updateSet }
    );
    if (saved.modifiedCount !== 1) return;

    const latest = await GameRoom.findById(doc._id).lean();
    if (latest) emitSanitizedRoom(io, latest.room as Room);
  } catch (error) {
    console.warn("[turns] Failed to reveal letter step:", error instanceof Error ? error.message : error);
  }
}

export function scheduleBotTurnActions(io: SocketEmitter, room: Room, promptJson: string): void {
  if (room.status !== "playing" || room.turnResolvedAt) return;

  let parsed: { title: string; prompt: string; hint: string; botWrongGuesses?: string[] };
  try {
    parsed = JSON.parse(promptJson) as { title: string; prompt: string; hint: string; botWrongGuesses?: string[] };
  } catch {
    return;
  }

  const performerId = room.activePlayerIds[room.currentPlayerIndex];
  const wrongGuesses = parsed.botWrongGuesses?.length ? parsed.botWrongGuesses : ["wild guess", "something dramatic", "funny movie"];
  const usedTexts = new Set<string>();

  // Reveal 1 new letter every 15 seconds for every performer (human and bot).
  const LETTER_REVEAL_INTERVAL_MS = 15_000;
  let revealCount = 1;
  for (let delay = LETTER_REVEAL_INTERVAL_MS; delay < LIVE_TURN_DURATION_MS; delay += LETTER_REVEAL_INTERVAL_MS) {
    const countForStep = revealCount;
    registerRoomTimer(room.code, setTimeout(() => { void revealNextLetterStep(io, room.code, room.turnNumber, countForStep); }, delay));
    revealCount += 1;
  }

  // Every bot that is NOT performing submits 1-2 timed guesses.
  const guessingBots = room.players.filter((player) => player.isDemo && room.activePlayerIds.includes(player.id) && player.id !== performerId);
  guessingBots.forEach((bot, index) => {
    const firstGuessPool = wrongGuesses.filter((guess) => !usedTexts.has(guess.toLowerCase()));
    const firstGuess = firstGuessPool[Math.floor(Math.random() * firstGuessPool.length)] ?? wrongGuesses[index % wrongGuesses.length]!;
    usedTexts.add(firstGuess.toLowerCase());
    const firstDelay = 6_000 + index * 2_800 + Math.floor(Math.random() * 4_500);
    registerRoomTimer(room.code, setTimeout(() => { void submitBotGuess(io, room.code, room.turnNumber, bot.id, firstGuess); }, firstDelay));

    if (Math.random() < 0.78) {
      const secondGuess = pickBotWarmGuess(parsed.title, wrongGuesses, usedTexts, index);
      usedTexts.add(secondGuess.toLowerCase());
      const secondDelay = 19_000 + index * 3_200 + Math.floor(Math.random() * 6_500);
      registerRoomTimer(room.code, setTimeout(() => { void submitBotGuess(io, room.code, room.turnNumber, bot.id, secondGuess); }, secondDelay));
    }
  });
}
