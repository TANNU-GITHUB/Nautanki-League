import { randomBytes, randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { GuestSession } from "../models/GuestSession.js";
import { GameRoom } from "../models/GameRoom.js";
import { hashGuestToken, requireGuest, type GuestRequest } from "../middleware/guest.middleware.js";
import type { Challenge, GameCategory, LiveMessage, LiveTurnResult, Player, Room, RoundRecord, ScoreSummary, Submission } from "../types/game.js";
import { env } from "../config/env.js";
import {
  LIVE_TURN_DURATION_MS,
  calculateTurnScoring,
  isPrivateMatch,
  localPromptMatch,
  sanitizeRoomForViewer
} from "../utils/liveGame.js";
import { generatePrompt, normalizeGameCategory, type GeneratedPrompt } from "../utils/prompts.js";
import { cancelBotTurnTimers, registerRoomTimer, scheduleBotTurnActions, type SocketEmitter } from "../utils/botRunner.js";
import { generateBotActingScript } from "../utils/botActingScript.js";

const router = Router();
const MAX_ROOM_PLAYERS = 4;
const liveTurnLocks = new Set<string>();
const liveAdvanceLocks = new Set<string>();
const liveChooseLocks = new Set<string>();
const liveMessagePlayerLocks = new Set<string>();
const CHOOSING_DURATION_MS = 15_000;
const REVEAL_DURATION_MS = 7_000;
const BOT_CATEGORIES: GameCategory[] = ["bollywood", "songs", "actor", "word"];
const AVATAR_COLORS = ["#ff8a65", "#4ea9c9", "#9b86d7", "#f2bd58", "#5eae88", "#e17b9f"];
const CHARACTER_IDS = ["man-beach", "man-casual", "man-hoodie", "man-punk", "woman-casual", "woman-formal", "woman-punk", "woman-soldier"];
const QUIPS = [
  "The imaginary stage crew is still talking about that finale.",
  "A bold artistic choice. The room has entered its notes.",
  "Somewhere, a very serious statue just nodded in approval.",
  "The spotlight has requested a moment to recover.",
  "That performance had the confidence of a penguin in a tuxedo."
];
const CHALLENGES: Challenge[] = [
  { id: "robot-on-a-date", title: "Robot on a first date", prompt: "Act like a robot trying very hard to seem casual on a first date.", hint: "Give your elbows a little mechanical confidence.", category: "CHARACTER", poseTemplateId: "robot-greeting", durationSeconds: 9 },
  { id: "invisible-orchestra", title: "The invisible orchestra", prompt: "Conduct the world’s most dramatic orchestra. The finale is approaching.", hint: "Make the final beat count.", category: "DRAMA", poseTemplateId: "conductor", durationSeconds: 9 },
  { id: "penguin-superhero", title: "Penguin superhero landing", prompt: "You have just landed on an iceberg to save the day. Own the moment.", hint: "Hold your heroic landing.", category: "ACTION", poseTemplateId: "hero-landing", durationSeconds: 9 },
  { id: "spaghetti-spy", title: "The spaghetti spy", prompt: "Sneak past the world’s most suspicious plate of spaghetti.", hint: "Freeze when you think you have been spotted.", category: "SILLY", poseTemplateId: "sneaky-step", durationSeconds: 9 },
  { id: "weather-presenter", title: "Weather from another planet", prompt: "Present a very serious forecast for a planet where it rains marshmallows.", hint: "Point to the imaginary forecast with conviction.", category: "IMPROV", poseTemplateId: "presenter", durationSeconds: 9 },
  { id: "tiny-victory", title: "The tiny victory", prompt: "Celebrate the smallest achievement as if you just won the universe.", hint: "Give the celebration a big finish.", category: "CELEBRATION", poseTemplateId: "victory", durationSeconds: 9 },
  { id: "museum-statue", title: "Museum statue after hours", prompt: "Come to life as a statue that has heard a very surprising secret.", hint: "Make your final pose statue-still.", category: "CHARACTER", poseTemplateId: "statue", durationSeconds: 9 },
  { id: "slow-motion", title: "Slow-motion action hero", prompt: "Dodge an imaginary obstacle in the slowest, most cinematic way possible.", hint: "Keep the movement controlled.", category: "ACTION", poseTemplateId: "dodge", durationSeconds: 9 }
];

function guest(req: Request) { return (req as GuestRequest).guest; }
function roomCode(value: string): string { return value.replace(/\s/g, "").toUpperCase().slice(0, 6); }
function chooseChallenge(seed?: number): Challenge {
  const index = typeof seed === "number" ? seed % CHALLENGES.length : Math.floor(Math.random() * CHALLENGES.length);
  return CHALLENGES[index] ?? CHALLENGES[0]!;
}
function newCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}
function createId(prefix: string): string { return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`; }
function fail(res: Response, status: number, message: string): void { res.status(status).json({ message }); }
function getIo(req: Request): SocketEmitter {
  return req.app.get("io") as SocketEmitter;
}
function emitRoomIo(io: SocketEmitter, room: Room): void {
  if (!io) return;
  for (const player of room.players) {
    if (player.isDemo) continue;
    io.to(`player:${player.id}`).emit("room:updated", sanitizeRoomForViewer(room, player.id));
  }
}
function emitRoom(req: Request, room: Room): void {
  emitRoomIo(getIo(req), room);
}
function emitPrivatePromptIo(io: SocketEmitter, room: Room, promptJson: string): void {
  const performerId = room.activePlayerIds[room.currentPlayerIndex];
  const performer = room.players.find((player) => player.id === performerId);
  if (!performerId || !promptJson || performer?.isDemo) return;
  try { io?.to(`player:${performerId}`).emit("live:prompt", { ...JSON.parse(promptJson), turnEndsAt: room.turnEndsAt }); }
  catch { /* Invalid persisted prompt; a new turn can issue a fresh one. */ }
}
function publicActingChallenge(generated?: GeneratedPrompt): Challenge {
  return {
    id: "live-guessing",
    title: "Mystery act",
    prompt: "Watch the live performer and guess what they are acting out.",
    hint: "",
    category: generated?.categoryLabel ?? "MIX",
    poseTemplateId: "live-camera",
    durationSeconds: Math.round(LIVE_TURN_DURATION_MS / 1000),
    ...(generated ? { wordMask: generated.wordMask, wordMeta: generated.wordMeta } : {})
  };
}
function publicChoosingChallenge(performerName = "Performer"): Challenge {
  return {
    id: "choosing-category",
    title: "Choosing theme",
    prompt: `${performerName} is choosing this turn’s theme…`,
    hint: "Get ready to act or guess!",
    category: "PICKING THEME",
    poseTemplateId: "live-camera",
    durationSeconds: Math.round(LIVE_TURN_DURATION_MS / 1000)
  };
}
function randomBotCategory(): GameCategory {
  return BOT_CATEGORIES[Math.floor(Math.random() * BOT_CATEGORIES.length)] ?? "bollywood";
}
type RoomDocLike = { save: () => Promise<unknown>; room: Room; privatePrompt?: string | null; usedPrompts?: string[] | null };
async function saveAndBroadcastIo(io: SocketEmitter, doc: { save: () => Promise<unknown>; room: Room }, room: Room): Promise<void> {
  doc.room = room;
  await doc.save();
  emitRoomIo(io, room);
}
async function autoChooseMixIo(io: SocketEmitter, code: string, expectedTurn: number): Promise<void> {
  if (liveChooseLocks.has(code)) return;
  liveChooseLocks.add(code);
  try {
    const doc = await GameRoom.findOne({ code });
    if (!doc) return;
    const room = doc.room as Room;
    if (room.status !== "playing" || room.turnNumber !== expectedTurn || room.turnPhase !== "choosing") return;
    const activeId = room.activePlayerIds[room.currentPlayerIndex];
    const performer = room.players.find((item) => item.id === activeId);
    await beginActingTurnIo(io, doc, room, performer, "mix");
  } catch (error) {
    console.warn("[turns] Auto-choose theme failed:", error instanceof Error ? error.message : error);
  } finally {
    liveChooseLocks.delete(code);
  }
}
async function autoFinishTurnIo(io: SocketEmitter, code: string, expectedTurn: number): Promise<void> {
  if (liveTurnLocks.has(code)) return;
  liveTurnLocks.add(code);
  try {
    const doc = await GameRoom.findOne({ code });
    if (!doc) return;
    const room = doc.room as Room;
    if (room.status !== "playing" || room.turnNumber !== expectedTurn || room.turnPhase === "choosing" || room.turnResolvedAt) return;
    await finishTurnCore(io, doc, room);
  } catch (error) {
    console.warn("[turns] Auto-finish turn failed:", error instanceof Error ? error.message : error);
  } finally {
    liveTurnLocks.delete(code);
  }
}
async function autoAdvanceTurnIo(io: SocketEmitter, code: string, expectedTurn: number): Promise<void> {
  if (liveAdvanceLocks.has(code)) return;
  liveAdvanceLocks.add(code);
  try {
    const doc = await GameRoom.findOne({ code });
    if (!doc) return;
    const room = doc.room as Room;
    if (room.status !== "playing" || room.turnNumber !== expectedTurn || !room.turnResolvedAt) return;
    await advanceTurnCore(io, doc, room);
  } catch (error) {
    console.warn("[turns] Auto-advance turn failed:", error instanceof Error ? error.message : error);
  } finally {
    liveAdvanceLocks.delete(code);
  }
}
async function beginActingTurnIo(
  io: SocketEmitter,
  doc: RoomDocLike,
  baseRoom: Room,
  performer: Player | undefined,
  category: GameCategory
): Promise<Room> {
  cancelBotTurnTimers(baseRoom.code);
  const isBot = Boolean(performer?.isDemo);
  const usedPrompts = Array.isArray(doc.usedPrompts) ? doc.usedPrompts.map(String) : [];
  const generated = await generatePrompt(category, usedPrompts, { easy: isBot });
  const privatePrompt = serializePrivatePrompt(generated);
  const botScript = isBot ? await generateBotActingScript(generated, { easy: true }) : null;
  const updated: Room = {
    ...baseRoom,
    status: "playing",
    gameCategory: category,
    turnPhase: "acting",
    choosingEndsAt: null,
    challenge: publicActingChallenge(generated),
    turnEndsAt: Date.now() + LIVE_TURN_DURATION_MS,
    turnResolvedAt: null,
    liveMessages: [],
    lastTurnResult: null,
    botClue: isBot ? { text: generated.botClue, maskLevel: 0 } : null,
    botScript
  };
  doc.privatePrompt = privatePrompt;
  doc.usedPrompts = [...usedPrompts, generated.title];
  await saveAndBroadcastIo(io, doc, updated);
  emitPrivatePromptIo(io, updated, privatePrompt);
  scheduleBotTurnActions(io, updated, privatePrompt);
  registerRoomTimer(
    updated.code,
    setTimeout(() => { void autoFinishTurnIo(io, updated.code, updated.turnNumber); }, LIVE_TURN_DURATION_MS + 100)
  );
  return updated;
}
async function startTurnForPerformerIo(
  io: SocketEmitter,
  doc: RoomDocLike,
  baseRoom: Room,
  performer: Player | undefined
): Promise<Room> {
  cancelBotTurnTimers(baseRoom.code);
  // Bots immediately pick a random theme and start an easy act with Groq 3D steps.
  if (performer?.isDemo) {
    return beginActingTurnIo(io, doc, baseRoom, performer, randomBotCategory());
  }
  // Human performers choose what act theme they want on each of their own turns.
  const updated: Room = {
    ...baseRoom,
    status: "playing",
    turnPhase: "choosing",
    choosingEndsAt: Date.now() + CHOOSING_DURATION_MS,
    turnEndsAt: null,
    turnResolvedAt: null,
    challenge: publicChoosingChallenge(performer?.displayName),
    liveMessages: [],
    lastTurnResult: null,
    botClue: null,
    botScript: null
  };
  doc.privatePrompt = "";
  await saveAndBroadcastIo(io, doc, updated);
  registerRoomTimer(
    updated.code,
    setTimeout(() => { void autoChooseMixIo(io, updated.code, updated.turnNumber); }, CHOOSING_DURATION_MS + 100)
  );
  return updated;
}
function serializePrivatePrompt(generated: GeneratedPrompt): string {
  return JSON.stringify({
    title: generated.title,
    prompt: generated.prompt,
    hint: generated.hint,
    categoryLabel: generated.categoryLabel,
    wordMask: generated.wordMask,
    wordMeta: generated.wordMeta,
    revealOrder: generated.revealOrder,
    botClue: generated.botClue,
    botWrongGuesses: generated.botWrongGuesses
  });
}
async function scoreLiveGuesses(promptJson: string, guesses: LiveMessage[], timeoutMs = 10_000): Promise<{ scores: number[]; judgedBy: "gemini" | "local" }> {
  const prompt = JSON.parse(promptJson) as { title: string; prompt: string };
  if (env.GEMINI_API_KEY && guesses.length) {
    try {
      const input = [
        "You are the answer judge for a friendly live charades guessing game.",
        `Secret answer: ${prompt.title}. ${prompt.prompt}`,
        'Score every guess from 0 to 100 for semantic closeness. Accept synonyms and reasonable paraphrases. Do not reward guesses for generic shared words. Return ONLY valid JSON: {"scores":[{"id":"guess id","score":0}]}',
        "Guesses:", JSON.stringify(guesses.map((item) => ({ id: item.id, text: item.text })))
      ].join("\n");
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          model: env.GEMINI_MODEL,
          store: false,
          input,
          response_format: {
            type: "object",
            properties: {
              scores: {
                type: "array",
                items: {
                  type: "object",
                  properties: { id: { type: "string" }, score: { type: "integer" } },
                  required: ["id", "score"],
                  additionalProperties: false
                }
              }
            },
            required: ["scores"],
            additionalProperties: false
          }
        }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) throw new Error(`Gemini scoring returned HTTP ${response.status}`);
      const body = await response.json() as { steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };
      const output = (body.steps ?? []).filter((step) => step.type === "model_output").flatMap((step) => step.content ?? []).map((part) => part.text ?? "").join("\n");
      const jsonText = output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1);
      const parsed = JSON.parse(jsonText) as { scores?: Array<{ id?: string; score?: number }> };
      const scoreMap = new Map((parsed.scores ?? []).map((item) => [String(item.id), Number(item.score)]));
      const scores = guesses.map((guess) => {
        const score = scoreMap.get(guess.id);
        return Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score!))) : localPromptMatch(prompt, guess.text);
      });
      return { scores, judgedBy: "gemini" };
    } catch (error) {
      console.warn("[live-game] Gemini judge unavailable; using local similarity:", error instanceof Error ? error.message : error);
    }
  }
  return { scores: guesses.map((guess) => localPromptMatch(prompt, guess.text)), judgedBy: "local" };
}
async function findRoom(codeInput: string) {
  const code = roomCode(codeInput);
  if (!/^[A-Z0-9]{6}$/.test(code)) return null;
  return GameRoom.findOne({ code });
}
function currentPlayerId(req: Request, doc: { members?: unknown }): string | undefined {
  const members = (doc.members ?? {}) as Record<string, string>;
  return members[guest(req).guestId];
}
async function memberRoom(req: Request, res: Response) {
  const doc = await findRoom(String(req.params.code ?? ""));
  if (!doc) { fail(res, 404, "We couldn’t find that room. Check the six-character code."); return null; }
  if (!currentPlayerId(req, doc)) { fail(res, 403, "You are not a member of this room. Join with its room code first."); return null; }
  return doc;
}
async function saveAndBroadcast(req: Request, doc: { save: () => Promise<unknown>; room: Room }, room: Room): Promise<void> {
  doc.room = room;
  await doc.save();
  emitRoom(req, room);
}
function isHost(room: Room, playerId: string): boolean { return room.hostPlayerId === playerId; }
function makePlayer(name: string, index: number, isHostPlayer = false, isDemo = false): Player {
  return {
    id: createId(isDemo ? "bot" : "player"),
    displayName: name,
    avatarColor: AVATAR_COLORS[index % AVATAR_COLORS.length]!,
    characterId: CHARACTER_IDS[index % CHARACTER_IDS.length]!,
    isHost: isHostPlayer,
    isReady: isHostPlayer || isDemo,
    isConnected: true,
    isDemo
  };
}
function demoScoreFor(seed: string, round: number): ScoreSummary {
  const base = Array.from(seed).reduce((sum, char) => sum + char.charCodeAt(0), round * 13) % 31;
  return { poseScore: 64 + (base % 31), holdScore: 61 + ((base * 3) % 35), confidence: 0.78 + ((base % 20) / 100), validFrameRatio: 0.8 + ((base % 15) / 100), isDemoScore: true };
}
function makeDemoSubmission(playerId: string, challengeId: string, round: number): Submission {
  return { id: createId("submission"), playerId, challengeId, score: demoScoreFor(playerId, round), hasClip: false, shared: true, voteCount: 0 };
}
function updateVoteCounts(room: Room): Room {
  const submissions = room.submissions.map((submission) => ({
    ...submission,
    voteCount: Object.values(room.votes).filter((id) => id === submission.playerId).length
  }));
  return { ...room, submissions };
}
function addDemoVotes(roomInput: Room): Room {
  const room = { ...roomInput, votes: { ...roomInput.votes } };
  for (const id of room.activePlayerIds) {
    const player = room.players.find((item) => item.id === id);
    if (player?.isDemo && !room.votes[id]) {
      const nominees = room.submissions.filter((submission) => submission.playerId !== id);
      if (nominees.length) room.votes[id] = nominees[(room.currentRound + player.displayName.length) % nominees.length]!.playerId;
    }
  }
  return updateVoteCounts(room);
}
function getResults(room: Room): RoundRecord {
  const poseWinner = [...room.submissions].sort((a, b) => b.score.poseScore - a.score.poseScore)[0];
  const crowdWinner = [...room.submissions].sort((a, b) => b.voteCount - a.voteCount)[0];
  return {
    roundNumber: room.currentRound,
    challenge: room.challenge,
    submissions: room.submissions,
    votes: room.votes,
    poseWinnerId: poseWinner?.playerId ?? null,
    crowdWinnerId: crowdWinner && crowdWinner.voteCount > 0 ? crowdWinner.playerId : null,
    quip: QUIPS[(room.currentRound + room.submissions.length) % QUIPS.length]!
  };
}

// Guest identity: a random bearer token is stored as a hash in MongoDB, never in room data.
router.post("/api/guest-session", async (req, res, next) => {
  try {
    const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
    if (displayName.length < 2 || displayName.length > 18) return fail(res, 400, "Use a display name between 2 and 18 characters.");
    const token = randomBytes(32).toString("base64url");
    const guestId = createId("guest");
    await GuestSession.create({ guestId, tokenHash: hashGuestToken(token), displayName, expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) });
    res.status(201).json({ guestId, guestToken: token, displayName });
  } catch (error) { next(error); }
});
router.get("/api/guest-session", requireGuest, (req, res) => res.json(guest(req)));
router.patch("/api/guest-session", requireGuest, async (req, res, next) => {
  try {
    const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
    if (displayName.length < 2 || displayName.length > 18) return fail(res, 400, "Use a display name between 2 and 18 characters.");
    await GuestSession.updateOne({ guestId: guest(req).guestId }, { $set: { displayName, expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) } });
    res.json({ ...guest(req), displayName });
  } catch (error) { next(error); }
});

router.post("/api/rooms", requireGuest, async (req, res, next) => {
  try {
    const roundCount: 3 | 5 | null = req.body?.roundCount === 5 ? 5 : req.body?.roundCount === 3 ? 3 : null;
    if (!roundCount) return fail(res, 400, "Choose either 3 or 5 rounds.");
    const gameCategory = normalizeGameCategory(req.body?.gameCategory);
    let code = newCode();
    while (await GameRoom.exists({ code })) code = newCode();
    const player = makePlayer(guest(req).displayName, 0, true);
    const room: Room = { code, hostPlayerId: player.id, players: [player], roundCount, gameCategory, currentRound: 0, status: "lobby", challenge: publicActingChallenge(), activePlayerIds: [], currentPlayerIndex: 0, submissions: [], votes: {}, history: [], createdAt: Date.now(), turnNumber: 0, totalTurnCount: 0, turnEndsAt: null, turnResolvedAt: null, liveMessages: [], liveScores: {}, turnHistory: [], lastTurnResult: null, botClue: null, botScript: null };
    await GameRoom.create({ code, room, privatePrompt: "", usedPrompts: [], members: { [guest(req).guestId]: player.id } });
    res.status(201).json({ room, playerId: player.id });
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/join", requireGuest, async (req, res, next) => {
  try {
    const doc = await findRoom(String(req.params.code));
    if (!doc) return fail(res, 404, "We couldn’t find that room. Check the six-character code.");
    const room = doc.room as Room;
    const members = (doc.members ?? {}) as Record<string, string>;
    const existingPlayerId = members[guest(req).guestId];
    if (existingPlayerId) return res.json({ room, playerId: existingPlayerId });
    if (room.status !== "lobby") return fail(res, 409, "This room has already started. Ask the host for a new room.");
    if (room.players.length >= MAX_ROOM_PLAYERS) return fail(res, 409, "This room is full. Nautanki League supports a maximum of four players.");
    const player = makePlayer(guest(req).displayName, room.players.length);
    const guestId = guest(req).guestId;
    // Atomically claim an open seat and reserve this guest ID. MongoDB rechecks
    // the fourth-seat predicate for concurrent joins, preventing a fifth player.
    const saved = await GameRoom.updateOne(
      {
        _id: doc._id,
        "room.status": "lobby",
        [`room.players.${MAX_ROOM_PLAYERS - 1}`]: { $exists: false },
        [`members.${guestId}`]: { $exists: false },
      },
      {
        $push: { "room.players": player },
        $set: { [`members.${guestId}`]: player.id },
      }
    );
    if (saved.modifiedCount !== 1) return fail(res, 409, "This room is full or has already started. Nautanki League supports a maximum of four players.");
    const latest = await findRoom(String(req.params.code));
    if (!latest) return fail(res, 404, "We couldn’t find that room. Check the six-character code.");
    const updated = latest.room as Room;
    emitRoom(req, updated);
    res.status(201).json({ room: updated, playerId: player.id });
  } catch (error) { next(error); }
});

router.get("/api/rooms/:code", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res);
    if (!doc) return;
    const playerId = currentPlayerId(req, doc)!;
    res.json({ room: sanitizeRoomForViewer(doc.room as Room, playerId), playerId });
  } catch (error) { next(error); }
});

router.patch("/api/rooms/:code/ready", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const playerId = currentPlayerId(req, doc)!;
    const player = room.players.find((item) => item.id === playerId);
    if (!player || player.isDemo || room.status !== "lobby") return fail(res, 409, "Ready status can only be changed by a player in the lobby.");
    const updated = { ...room, players: room.players.map((item) => item.id === playerId ? { ...item, isReady: Boolean(req.body?.isReady) } : item) };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.patch("/api/rooms/:code/settings", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const playerId = currentPlayerId(req, doc)!;
    if (!isHost(room, playerId)) return fail(res, 403, "Only the host can change match settings.");
    if (room.status !== "lobby") return fail(res, 409, "Match settings are locked after the game starts.");
    const hasRoundCount = req.body?.roundCount !== undefined;
    const hasCategory = req.body?.gameCategory !== undefined;
    if (!hasRoundCount && !hasCategory) return fail(res, 400, "Provide roundCount or gameCategory to update.");
    const roundCount: 3 | 5 | null = hasRoundCount
      ? (req.body?.roundCount === 5 ? 5 : req.body?.roundCount === 3 ? 3 : null)
      : room.roundCount;
    if (!roundCount) return fail(res, 400, "Choose either 3 or 5 rounds.");
    const gameCategory = hasCategory ? normalizeGameCategory(req.body?.gameCategory) : (room.gameCategory ?? "mix");
    const updated = { ...room, roundCount, gameCategory };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/demo-players", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const playerId = currentPlayerId(req, doc)!;
    if (!isHost(room, playerId)) return fail(res, 403, "Only the host can add bots.");
    if (room.status !== "lobby") return fail(res, 409, "Bots can only be added before the match starts.");
    if (room.players.length >= MAX_ROOM_PLAYERS) return fail(res, 409, "This room is already full (4 players max).");
    const requestedCount = Number(req.body?.count);
    const maxToAdd = Number.isInteger(requestedCount) && requestedCount > 0
      ? Math.min(requestedCount, MAX_ROOM_PLAYERS - room.players.length)
      : MAX_ROOM_PLAYERS - room.players.length;
    const names = ["MochiBot", "Captain Wobble", "Disco Fern", "Pixel Pickle", "Noodle Wizard"];
    const players = [...room.players];
    let added = 0;
    let nameIndex = 0;
    while (added < maxToAdd && players.length < MAX_ROOM_PLAYERS && nameIndex < names.length * 2) {
      const name = names[nameIndex % names.length]!;
      if (!players.some((item) => item.displayName === name)) {
        players.push(makePlayer(name, players.length, false, true));
        added += 1;
      }
      nameIndex += 1;
    }
    const updated = { ...room, players };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.patch("/api/rooms/:code/demo-players/:playerId/connection", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const requester = currentPlayerId(req, doc)!;
    if (!isHost(room, requester)) return fail(res, 403, "Only the host can update demo players.");
    const demo = room.players.find((item) => item.id === req.params.playerId && item.isDemo);
    if (!demo || room.status !== "lobby") return fail(res, 404, "Demo player not found in this lobby.");
    const updated = { ...room, players: room.players.map((item) => item.id === demo.id ? { ...item, isConnected: Boolean(req.body?.isConnected) } : item) };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.patch("/api/rooms/:code/players/me/character", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const playerId = currentPlayerId(req, doc)!;
    const characterId = String(req.body?.characterId ?? "");
    if (!CHARACTER_IDS.includes(characterId)) return fail(res, 400, "Choose one of the available characters.");
    const updated = { ...room, players: room.players.map((item) => item.id === playerId ? { ...item, characterId } : item) };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.delete("/api/rooms/:code/players/:playerId", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const requester = currentPlayerId(req, doc)!; const targetId = String(req.params.playerId);
    const target = room.players.find((item) => item.id === targetId);
    if (!target || target.isHost) return fail(res, 404, "That player cannot be removed.");
    if (!isHost(room, requester) || !target.isDemo) return fail(res, 403, "Only the host can remove simulated players.");
    const updated = { ...room, players: room.players.filter((item) => item.id !== targetId) };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

async function finishTurnCore(io: SocketEmitter, doc: RoomDocLike, room: Room): Promise<Room> {
  const privatePrompt = String(doc.privatePrompt ?? "");
  if (!privatePrompt) throw new Error("The secret prompt is missing. Ask the host to restart the match.");
  const activeId = room.activePlayerIds[room.currentPlayerIndex];
  const existingMessages = room.liveMessages ?? [];
  const unscoredGuesses = existingMessages.filter((message) => message.kind === "guess" && typeof message.matchScore !== "number");
  let mergedMessages = existingMessages;
  let fallbackJudgedBy: "gemini" | "local" = "local";

  if (unscoredGuesses.length) {
    const judged = await scoreLiveGuesses(privatePrompt, unscoredGuesses);
    fallbackJudgedBy = judged.judgedBy;
    const scoredMap = new Map(unscoredGuesses.map((guess, index) => [guess.id, Math.max(0, Math.min(100, Math.round(judged.scores[index] ?? 0)))]));
    mergedMessages = existingMessages.map((message) => {
      if (!scoredMap.has(message.id)) return message;
      const matchScore = scoredMap.get(message.id)!;
      return {
        ...message,
        matchScore,
        judgedBy: judged.judgedBy,
        ...(isPrivateMatch(matchScore) ? { hiddenFromOthers: true } : {})
      };
    });
  }

  const usedGemini = mergedMessages.some((message) => message.kind === "guess" && message.judgedBy === "gemini")
    || fallbackJudgedBy === "gemini";
  const scoring = calculateTurnScoring(room, mergedMessages, activeId ?? "");
  const winnerMessage = scoring.winnerMessage;
  const performer = room.players.find((item) => item.id === activeId);
  const winner = winnerMessage ? room.players.find((item) => item.id === winnerMessage.playerId) : undefined;
  const target = JSON.parse(privatePrompt) as { title: string; prompt: string };
  const matchScore = winnerMessage ? Math.max(0, Math.min(100, Math.round(winnerMessage.matchScore ?? 0))) : 0;
  const scoringGuessers = scoring.scores.filter((entry) => entry.role === "guesser" && entry.points > 0).length;
  const message = winner
    ? scoringGuessers > 1
      ? `${winner.displayName} led with ${matchScore}% match! Points were shared by guess accuracy and speed.`
      : `${winner.displayName} had the closest guess (${matchScore}% match)!`
    : existingMessages.some((item) => item.kind === "guess")
      ? "No guess matched this turn. Better luck next time!"
      : "No guesses this turn. Better luck next time!";

  const result: LiveTurnResult = {
    turnNumber: room.turnNumber,
    prompt: target.title,
    performerId: activeId ?? "",
    performerName: performer?.displayName ?? "Performer",
    winnerId: winner?.id ?? null,
    winnerName: winner?.displayName ?? null,
    winningGuess: winnerMessage?.text ?? null,
    matchScore,
    judgedBy: usedGemini ? "gemini" : "local",
    message,
    completedAt: Date.now(),
    scores: scoring.scores
  };
  const now = Date.now();
  cancelBotTurnTimers(room.code);
  const updated: Room = {
    ...room,
    turnPhase: "reveal",
    choosingEndsAt: null,
    liveMessages: scoring.messages,
    liveScores: scoring.liveScores,
    lastTurnResult: result,
    turnHistory: [...(room.turnHistory ?? []), result],
    turnResolvedAt: now,
    turnEndsAt: now + REVEAL_DURATION_MS,
    botClue: null,
    botScript: null
  };
  doc.privatePrompt = "";
  await saveAndBroadcastIo(io, doc, updated);
  registerRoomTimer(
    room.code,
    setTimeout(() => { void autoAdvanceTurnIo(io, room.code, updated.turnNumber); }, REVEAL_DURATION_MS + 100)
  );
  return updated;
}

async function advanceTurnCore(io: SocketEmitter, doc: RoomDocLike, room: Room): Promise<Room> {
  cancelBotTurnTimers(room.code);
  const nextTurn = room.turnNumber + 1;
  if (nextTurn > room.totalTurnCount) {
    const finished: Room = { ...room, status: "results", turnPhase: undefined, choosingEndsAt: null, turnEndsAt: null, turnResolvedAt: null, botClue: null, botScript: null };
    await saveAndBroadcastIo(io, doc, finished);
    return finished;
  }
  const activePlayerIds = room.activePlayerIds;
  const nextIndex = (nextTurn - 1) % activePlayerIds.length;
  const nextPerformer = room.players.find((player) => player.id === activePlayerIds[nextIndex]);
  const baseRoom: Room = {
    ...room,
    status: "playing",
    turnNumber: nextTurn,
    currentRound: Math.floor((nextTurn - 1) / activePlayerIds.length) + 1,
    currentPlayerIndex: nextIndex,
    liveMessages: [],
    lastTurnResult: null,
    turnResolvedAt: null,
    botClue: null,
    botScript: null
  };
  return startTurnForPerformerIo(io, doc, baseRoom, nextPerformer);
}

router.post("/api/rooms/:code/start", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const requester = currentPlayerId(req, doc)!;
    if (!isHost(room, requester)) return fail(res, 403, "Only the host can start the game.");
    if (room.status === "playing") return res.json(sanitizeRoomForViewer(room, requester));
    const activePlayers = room.players.filter((player) => player.isReady && player.isConnected);
    const realActiveCount = activePlayers.filter((player) => !player.isDemo).length;
    const activePlayerIds = activePlayers.map((player) => player.id);
    if (realActiveCount < 1) return fail(res, 409, "At least one real player must be ready before starting.");
    if (activePlayerIds.length < 2) return fail(res, 409, "Invite another friend or add a bot so at least two players are ready.");
    if (activePlayerIds.length > MAX_ROOM_PLAYERS) return fail(res, 409, "A live room supports a maximum of four players.");
    const totalTurnCount = room.roundCount * activePlayerIds.length;
    const firstPerformer = activePlayers[0];
    const baseRoom: Room = {
      ...room,
      status: "playing",
      currentRound: 1,
      activePlayerIds,
      currentPlayerIndex: 0,
      submissions: [],
      votes: {},
      turnNumber: 1,
      totalTurnCount,
      turnEndsAt: null,
      turnResolvedAt: null,
      liveMessages: [],
      liveScores: Object.fromEntries(activePlayerIds.map((id) => [id, 0])),
      turnHistory: [],
      lastTurnResult: null,
      botClue: null,
      botScript: null
    };
    doc.usedPrompts = [];
    const updated = await startTurnForPerformerIo(getIo(req), doc, baseRoom, firstPerformer);
    res.json(sanitizeRoomForViewer(updated, requester));
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/choose-category", requireGuest, async (req, res, next) => {
  const doc = await memberRoom(req, res); if (!doc) return;
  const code = roomCode(String(req.params.code ?? ""));
  const playerId = currentPlayerId(req, doc)!;
  if (liveChooseLocks.has(code)) return res.json(sanitizeRoomForViewer(doc.room as Room, playerId));
  liveChooseLocks.add(code);
  try {
    const room = doc.room as Room;
    if (room.status !== "playing") return fail(res, 409, "The match is not currently live.");
    if (room.turnPhase !== "choosing") return res.json(sanitizeRoomForViewer(room, playerId));
    const activeId = room.activePlayerIds[room.currentPlayerIndex];
    const isPerformer = playerId === activeId;
    const timedOut = req.body?.auto === true && Date.now() >= (room.choosingEndsAt ?? 0);
    if (!isPerformer && !timedOut) return fail(res, 403, "Only the active performer can choose this turn’s category.");
    const performer = room.players.find((item) => item.id === activeId);
    const chosenCategory = normalizeGameCategory(req.body?.gameCategory);
    const updated = await beginActingTurnIo(getIo(req), doc, room, performer, chosenCategory);
    res.json(sanitizeRoomForViewer(updated, playerId));
  } catch (error) { next(error); }
  finally { liveChooseLocks.delete(code); }
});

router.post("/api/rooms/:code/live-message", requireGuest, async (req, res, next) => {
  const doc = await memberRoom(req, res); if (!doc) return;
  const code = roomCode(String(req.params.code ?? ""));
  const playerId = currentPlayerId(req, doc)!;
  const lockKey = `${code}:${playerId}`;
  if (liveMessagePlayerLocks.has(lockKey)) return fail(res, 429, "Please wait for your previous message to be sent.");
  liveMessagePlayerLocks.add(lockKey);
  try {
    const room = doc.room as Room;
    const activeId = room.activePlayerIds[room.currentPlayerIndex];
    if (room.status !== "playing" || room.turnPhase === "choosing" || room.turnResolvedAt || !room.turnEndsAt || Date.now() > room.turnEndsAt) return fail(res, 409, room.turnPhase === "choosing" ? "Wait for the performer to choose a category first." : "This acting turn is closed.");
    const kind = req.body?.kind === "guess" ? "guess" : req.body?.kind === "comment" ? "comment" : null;
    const value = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!kind) return fail(res, 400, "Choose either a guess or a comment.");
    if (!value || value.length > 140) return fail(res, 400, "Write between 1 and 140 characters.");
    if (kind === "guess" && playerId === activeId) return fail(res, 403, "The performer cannot guess their own prompt.");
    const liveMessages = room.liveMessages ?? [];
    if (kind === "guess" && liveMessages.filter((message) => message.playerId === playerId && message.kind === "guess").length >= 5) return fail(res, 429, "You have used all five guesses for this turn.");
    const player = room.players.find((item) => item.id === playerId);
    if (!player) return fail(res, 403, "You are not an active player in this room.");

    const message: LiveMessage = { id: createId("message"), playerId, displayName: player.displayName, kind, text: value, createdAt: Date.now() };
    const privatePrompt = String(doc.privatePrompt ?? "");
    if (privatePrompt) {
      // Score immediately (for both guesses and comments) so any >= 50% match is never shown to other players.
      const judged = await scoreLiveGuesses(privatePrompt, [message], 4_000);
      const matchScore = Math.max(0, Math.min(100, Math.round(judged.scores[0] ?? 0)));
      message.matchScore = matchScore;
      message.judgedBy = judged.judgedBy;
      if (isPrivateMatch(matchScore)) {
        message.hiddenFromOthers = true;
      }
    }

    // Atomically push so concurrent messages from different players never overwrite each other.
    const saved = await GameRoom.updateOne(
      {
        _id: doc._id,
        "room.status": "playing",
        "room.turnNumber": room.turnNumber,
        "room.turnResolvedAt": null,
        "room.turnEndsAt": { $gt: Date.now() }
      },
      { $push: { "room.liveMessages": message } }
    );
    if (saved.modifiedCount !== 1) return fail(res, 409, "This acting turn is closed.");

    const latest = await GameRoom.findById(doc._id).lean();
    if (!latest) return fail(res, 404, "We couldn’t find that room. Check the six-character code.");
    const updated = latest.room as Room;
    emitRoom(req, updated);
    res.status(201).json(sanitizeRoomForViewer(updated, playerId));
  } catch (error) { next(error); }
  finally { liveMessagePlayerLocks.delete(lockKey); }
});

router.post("/api/rooms/:code/finish-turn", requireGuest, async (req, res, next) => {
  const doc = await memberRoom(req, res); if (!doc) return;
  const code = roomCode(String(req.params.code ?? ""));
  const playerId = currentPlayerId(req, doc)!;
  if (liveTurnLocks.has(code)) return res.json(sanitizeRoomForViewer(doc.room as Room, playerId));
  liveTurnLocks.add(code);
  try {
    const room = doc.room as Room;
    if (room.status !== "playing") return fail(res, 409, "There is no active live turn.");
    if (room.turnPhase === "choosing") return fail(res, 409, "The performer is still choosing a category.");
    if (room.turnResolvedAt) return res.json(sanitizeRoomForViewer(room, playerId));
    const activeId = room.activePlayerIds[room.currentPlayerIndex];
    const activePerformer = room.players.find((item) => item.id === activeId);
    const isPerformer = playerId === activeId;
    const canForceFinish = (isPerformer || (Boolean(activePerformer?.isDemo) && isHost(room, playerId))) && req.body?.force === true;
    if (Date.now() < (room.turnEndsAt ?? 0) && !canForceFinish) return fail(res, 409, "The acting timer has not finished yet.");
    const privatePrompt = String(doc.privatePrompt ?? "");
    if (!privatePrompt) return fail(res, 500, "The secret prompt is missing. Ask the host to restart the match.");
    const updated = await finishTurnCore(getIo(req), doc, room);
    res.json(sanitizeRoomForViewer(updated, playerId));
  } catch (error) { next(error); }
  finally { liveTurnLocks.delete(code); }
});

router.post("/api/rooms/:code/advance-turn", requireGuest, async (req, res, next) => {
  const doc = await memberRoom(req, res); if (!doc) return;
  const code = roomCode(String(req.params.code ?? ""));
  const playerId = currentPlayerId(req, doc)!;
  if (liveAdvanceLocks.has(code)) return res.json(sanitizeRoomForViewer(doc.room as Room, playerId));
  liveAdvanceLocks.add(code);
  try {
    const room = doc.room as Room; const expectedTurn = Number(req.body?.turnNumber);
    if (room.status !== "playing") return res.json(sanitizeRoomForViewer(room, playerId));
    if (expectedTurn !== room.turnNumber) return res.json(sanitizeRoomForViewer(room, playerId));
    if (!room.turnResolvedAt) return fail(res, 409, "Finish the current turn before advancing.");
    if (Date.now() < (room.turnEndsAt ?? 0)) return fail(res, 409, "The result reveal is still in progress.");
    const updated = await advanceTurnCore(getIo(req), doc, room);
    res.json(sanitizeRoomForViewer(updated, playerId));
  } catch (error) { next(error); }
  finally { liveAdvanceLocks.delete(code); }
});

router.post("/api/rooms/:code/submissions", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const playerId = currentPlayerId(req, doc)!;
    const activeId = room.activePlayerIds[room.currentPlayerIndex];
    if (room.status !== "playing" || activeId !== playerId) return fail(res, 403, "It is not your turn to submit a performance.");
    if (room.submissions.some((item) => item.playerId === playerId)) return fail(res, 409, "A performance has already been submitted for this turn.");
    const raw = req.body?.score ?? {};
    const score: ScoreSummary = {
      poseScore: Number(raw.poseScore), holdScore: Number(raw.holdScore), confidence: Number(raw.confidence), validFrameRatio: Number(raw.validFrameRatio), isDemoScore: Boolean(raw.isDemoScore)
    };
    const bounded = [score.poseScore, score.holdScore].every((value) => Number.isFinite(value) && value >= 0 && value <= 100)
      && [score.confidence, score.validFrameRatio].every((value) => Number.isFinite(value) && value >= 0 && value <= 1);
    if (!bounded) return fail(res, 400, "The score is outside the allowed range.");
    const submission: Submission = { id: createId("submission"), playerId, challengeId: room.challenge.id, score, hasClip: false, shared: false, skipped: Boolean(req.body?.skipped), voteCount: 0 };
    const updated = { ...room, submissions: [...room.submissions, submission] };
    await saveAndBroadcast(req, doc, updated); res.status(201).json(updated);
  } catch (error) { next(error); }
});

router.delete("/api/rooms/:code/submissions/me", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const playerId = currentPlayerId(req, doc)!;
    if (room.status !== "playing" || room.activePlayerIds[room.currentPlayerIndex] !== playerId) return fail(res, 403, "Only the active player can retry this submission.");
    const updated = { ...room, submissions: room.submissions.filter((item) => item.playerId !== playerId) };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/submissions/me/share", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    let room = doc.room as Room; const playerId = currentPlayerId(req, doc)!;
    if (room.status !== "playing" || room.activePlayerIds[room.currentPlayerIndex] !== playerId) return fail(res, 403, "Only the active player can share this performance.");
    const submission = room.submissions.find((item) => item.playerId === playerId);
    if (!submission) return fail(res, 409, "Submit your performance before continuing.");
    room = { ...room, submissions: room.submissions.map((item) => item.playerId === playerId ? { ...item, shared: true } : item) };
    let nextIndex = room.currentPlayerIndex + 1;
    while (nextIndex < room.activePlayerIds.length) {
      const nextId = room.activePlayerIds[nextIndex]!; const nextPlayer = room.players.find((item) => item.id === nextId);
      if (nextPlayer?.isDemo) {
        if (!room.submissions.some((item) => item.playerId === nextId)) room = { ...room, submissions: [...room.submissions, makeDemoSubmission(nextId, room.challenge.id, room.currentRound)] };
        room = { ...room, currentPlayerIndex: nextIndex };
        nextIndex += 1;
        continue;
      }
      room = { ...room, currentPlayerIndex: nextIndex };
      await saveAndBroadcast(req, doc, room);
      return res.json({ room, nextPath: "setup" as const });
    }
    room = addDemoVotes({ ...room, status: "voting", currentPlayerIndex: Math.max(0, room.activePlayerIds.length - 1) });
    await saveAndBroadcast(req, doc, room);
    res.json({ room, nextPath: "vote" as const });
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/votes", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const voterId = currentPlayerId(req, doc)!; const nomineeId = String(req.body?.nomineeId ?? "");
    if (room.status !== "voting") return fail(res, 409, "Voting is closed.");
    if (room.votes[voterId]) return fail(res, 409, "Your vote is already locked in.");
    if (voterId === nomineeId) return fail(res, 400, "You cannot vote for your own performance.");
    if (!room.submissions.some((item) => item.playerId === nomineeId)) return fail(res, 404, "That performance is no longer available.");
    const updated = updateVoteCounts({ ...room, votes: { ...room.votes, [voterId]: nomineeId } });
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/reveal-results", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const requester = currentPlayerId(req, doc)!;
    if (!isHost(room, requester)) return fail(res, 403, "Only the host can reveal the results.");
    if (room.status !== "voting") return fail(res, 409, "This round is not ready for results.");
    const updated = { ...room, status: "results" as const, history: [...room.history, getResults(room)] };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/next-round", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const requester = currentPlayerId(req, doc)!;
    if (!isHost(room, requester)) return fail(res, 403, "Only the host can continue to the next round.");
    if (room.status !== "results") return fail(res, 409, "Reveal this round’s results first.");
    if (room.currentRound >= room.roundCount) {
      const finished = { ...room, status: "finished" as const };
      await saveAndBroadcast(req, doc, finished); return res.json({ room: finished, finished: true });
    }
    const updated: Room = { ...room, status: "playing", currentRound: room.currentRound + 1, challenge: chooseChallenge(room.currentRound + room.history.length), currentPlayerIndex: 0, submissions: [], votes: {} };
    await saveAndBroadcast(req, doc, updated); res.json({ room: updated, finished: false });
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/end", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const requester = currentPlayerId(req, doc)!;
    if (!isHost(room, requester)) return fail(res, 403, "Only the host can end the match.");
    const updated = { ...room, status: "finished" as const };
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/replay", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const requester = currentPlayerId(req, doc)!;
    if (!isHost(room, requester)) return fail(res, 403, "Only the host can start another match.");
    cancelBotTurnTimers(room.code);
    const players = room.players.map((player) => ({ ...player, isReady: player.isDemo ? true : player.isConnected }));
    const activePlayers = players.filter((player) => player.isConnected && player.isReady);
    const realActiveCount = activePlayers.filter((player) => !player.isDemo).length;
    const activePlayerIds = activePlayers.map((player) => player.id);
    if (realActiveCount < 1) return fail(res, 409, "At least one connected real player is needed to play again.");
    if (activePlayerIds.length < 2) return fail(res, 409, "At least two players (including bots) are needed to play again.");
    if (activePlayerIds.length > MAX_ROOM_PLAYERS) return fail(res, 409, "A live room supports a maximum of four players.");
    const firstPerformer = activePlayers[0];
    const baseRoom: Room = {
      ...room,
      players,
      status: "playing",
      currentRound: 1,
      activePlayerIds,
      currentPlayerIndex: 0,
      submissions: [],
      votes: {},
      history: [],
      turnNumber: 1,
      totalTurnCount: room.roundCount * activePlayerIds.length,
      turnEndsAt: null,
      turnResolvedAt: null,
      liveMessages: [],
      liveScores: Object.fromEntries(activePlayerIds.map((id) => [id, 0])),
      turnHistory: [],
      lastTurnResult: null,
      botClue: null,
      botScript: null
    };
    doc.usedPrompts = [];
    const updated = await startTurnForPerformerIo(getIo(req), doc, baseRoom, firstPerformer);
    res.json(sanitizeRoomForViewer(updated, requester));
  } catch (error) { next(error); }
});

router.post("/api/rooms/:code/reset", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const requester = currentPlayerId(req, doc)!;
    if (!isHost(room, requester)) return fail(res, 403, "Only the host can reset the room.");
    cancelBotTurnTimers(room.code);
    const updated: Room = { ...room, status: "lobby", gameCategory: "mix", currentRound: 0, currentPlayerIndex: 0, activePlayerIds: [], submissions: [], votes: {}, history: [], turnNumber: 0, totalTurnCount: 0, turnPhase: undefined, choosingEndsAt: null, turnEndsAt: null, turnResolvedAt: null, liveMessages: [], liveScores: {}, turnHistory: [], lastTurnResult: null, botClue: null, botScript: null, players: room.players.map((player) => ({ ...player, isReady: player.isHost || player.isDemo })) };
    doc.privatePrompt = "";
    doc.usedPrompts = [];
    await saveAndBroadcast(req, doc, updated); res.json(updated);
  } catch (error) { next(error); }
});

router.delete("/api/rooms/:code/leave", requireGuest, async (req, res, next) => {
  try {
    const doc = await memberRoom(req, res); if (!doc) return;
    const room = doc.room as Room; const playerId = currentPlayerId(req, doc)!;
    if (playerId === room.hostPlayerId) {
      cancelBotTurnTimers(room.code);
      await GameRoom.deleteOne({ _id: doc._id });
      const io = req.app.get("io") as { to: (roomCode: string) => { emit: (event: string, payload: unknown) => void } } | undefined;
      io?.to(room.code).emit("room:closed", { code: room.code });
      return res.json({ closed: true });
    }
    const members = (doc.members ?? {}) as Record<string, string>;
    delete members[guest(req).guestId]; doc.members = members;
    doc.markModified("members");
    const activePlayerIds = room.activePlayerIds.filter((id) => id !== playerId);
    const updated: Room = { ...room, players: room.players.filter((item) => item.id !== playerId), activePlayerIds, submissions: room.submissions.filter((item) => item.playerId !== playerId), currentPlayerIndex: Math.min(room.currentPlayerIndex, Math.max(0, activePlayerIds.length - 1)) };
    await saveAndBroadcast(req, doc, updated); res.json({ room: sanitizeRoomForViewer(updated, playerId), closed: false });
  } catch (error) { next(error); }
});

export default router;
