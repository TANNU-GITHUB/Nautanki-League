import type { BotActingBeat, BotActingScript, BotActionId, BotHandShape, BotMotionSpec, BotPoseSpec, Vec3Tuple } from "../types/game.js";
import { callGrokJson, getDirectorSource, isGrokConfigured } from "./grok.js";
import { sanitizeBotClue, type GeneratedPrompt } from "./prompts.js";

const VALID_HAND_SHAPES = new Set<BotHandShape>(["open", "fist", "point", "relaxed", "pinch"]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function readVec3(input: unknown, fallback: Vec3Tuple, normalize = true): Vec3Tuple {
  if (!Array.isArray(input) || input.length !== 3) return fallback;
  const x = Number(input[0]);
  const y = Number(input[1]);
  const z = Number(input[2]);
  if (![x, y, z].every(Number.isFinite)) return fallback;
  if (!normalize) return [x, y, z];
  const len = Math.hypot(x, y, z);
  if (len < 1e-4) return fallback;
  return [
    Math.round((x / len) * 1000) / 1000,
    Math.round((y / len) * 1000) / 1000,
    Math.round((z / len) * 1000) / 1000
  ];
}

function readHandShape(input: unknown, fallback: BotHandShape = "relaxed"): BotHandShape {
  const s = String(input ?? "").trim().toLowerCase() as BotHandShape;
  return VALID_HAND_SHAPES.has(s) ? s : fallback;
}

function sanitizePoseSpec(raw: unknown): BotPoseSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const rawHip = readVec3(p.hipOffset, [0, 0, 0], false);
  const spine = readVec3(p.spineDir, [0, 1, 0], true);
  // Keep character balanced upright (never upside down)
  if (spine[1] < 0.35) {
    const len = Math.hypot(spine[0], 0.35, spine[2]) || 1;
    spine[0] = Math.round((spine[0] / len) * 1000) / 1000;
    spine[1] = Math.round((0.35 / len) * 1000) / 1000;
    spine[2] = Math.round((spine[2] / len) * 1000) / 1000;
  }

  return {
    hipOffset: [
      clamp(rawHip[0], -0.22, 0.22),
      clamp(rawHip[1], -0.28, 0.24),
      clamp(rawHip[2], -0.2, 0.2)
    ],
    rootYaw: clamp(Number(p.rootYaw) || 0, -1.1, 1.1),
    spineDir: spine,
    shoulderTwist: clamp(Number(p.shoulderTwist) || 0, -0.75, 0.75),
    shoulderTilt: clamp(Number(p.shoulderTilt) || 0, -0.45, 0.45),
    headForward: readVec3(p.headForward, [0, 0, 1]),
    upperArmL: readVec3(p.upperArmL, [0.3, -0.94, 0.1]),
    lowerArmL: readVec3(p.lowerArmL, [0.15, -0.88, 0.4]),
    handDirL: readVec3(p.handDirL, [0.1, -0.85, 0.5]),
    fingerL: readHandShape(p.fingerL),
    upperArmR: readVec3(p.upperArmR, [-0.3, -0.94, 0.1]),
    lowerArmR: readVec3(p.lowerArmR, [-0.15, -0.88, 0.4]),
    handDirR: readVec3(p.handDirR, [-0.1, -0.85, 0.5]),
    fingerR: readHandShape(p.fingerR),
    upperLegL: readVec3(p.upperLegL, [0.08, -0.99, 0.06]),
    lowerLegL: readVec3(p.lowerLegL, [0.02, -0.99, -0.05]),
    upperLegR: readVec3(p.upperLegR, [-0.08, -0.99, 0.06]),
    lowerLegR: readVec3(p.lowerLegR, [-0.02, -0.99, -0.05])
  };
}

function sanitizeMotionSpec(raw: unknown): BotMotionSpec {
  const m = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    speed: clamp(Number(m.speed) || 2.4, 0.5, 11),
    hipBob: clamp(Number(m.hipBob) || 0.03, 0, 0.18),
    hipSway: clamp(Number(m.hipSway) || 0.03, 0, 0.14),
    armSwing: clamp(Number(m.armSwing) || 0.16, 0, 0.55),
    armPhase: clamp(Number(m.armPhase) || 1.2, 0, 3.14),
    spineSway: clamp(Number(m.spineSway) || 0.06, 0, 0.26),
    yawWave: clamp(Number(m.yawWave) || 0.12, 0, 0.55),
    headNod: clamp(Number(m.headNod) || 0.08, 0, 0.3),
    jitter: clamp(Number(m.jitter) || 0, 0, 0.055)
  };
}

function normalizeAiScript(
  rawBeats: Array<{ durationSec?: number; label?: string; pose?: unknown; motion?: unknown; energy?: number }>,
  requestedDuration: number,
  title: string,
  source: "groq" | "grok"
): BotActingScript | null {
  const parsedBeats: Array<{ durationSec: number; label: string; pose: BotPoseSpec; motion: BotMotionSpec; energy: number }> = [];

  for (const beat of rawBeats.slice(0, 8)) {
    const pose = sanitizePoseSpec(beat?.pose);
    if (!pose) continue;
    const rawLabel = typeof beat.label === "string" && beat.label.trim().length >= 3
      ? beat.label.trim().slice(0, 56)
      : "Acts out a dramatic move";
    parsedBeats.push({
      durationSec: clamp(Number(beat.durationSec) || 3, 1.8, 5),
      label: sanitizeBotClue(rawLabel, title),
      pose,
      motion: sanitizeMotionSpec(beat.motion),
      energy: clamp(Number(beat.energy) || 1, 0.6, 1.4)
    });
  }

  if (parsedBeats.length < 3) return null;

  const rawTotal = parsedBeats.reduce((sum, beat) => sum + beat.durationSec, 0);
  const targetDuration = clamp(Math.round(requestedDuration || rawTotal), 15, 20);
  const scale = targetDuration / rawTotal;

  let cursor = 0;
  const beats: BotActingBeat[] = parsedBeats.map((beat, index) => {
    const isLast = index === parsedBeats.length - 1;
    const durationSec = isLast
      ? Math.max(1.5, Math.round((targetDuration - cursor) * 10) / 10)
      : Math.max(1.5, Math.round(beat.durationSec * scale * 10) / 10);
    const startSec = Math.round(cursor * 10) / 10;
    cursor += durationSec;
    return {
      id: `beat_${index + 1}`,
      startSec,
      durationSec,
      pose: beat.pose,
      motion: beat.motion,
      label: beat.label,
      energy: beat.energy
    };
  });

  return {
    durationSeconds: clamp(Math.round(cursor * 10) / 10, 15, 20),
    source,
    startedAt: Date.now(),
    beats
  };
}

/** Minimal emergency fallback used ONLY when the AI API key is missing or unreachable. */
function buildEmergencyFallbackScript(generated: GeneratedPrompt): BotActingScript {
  const emergencyActions: Array<{ action: BotActionId; durationSec: number; label: string; energy: number }> = [
    { action: "wave", durationSec: 3, label: "Sets the stage to begin", energy: 1 },
    { action: "point_forward", durationSec: 3.5, label: "Points out the key action", energy: 1.15 },
    { action: "arms_wide", durationSec: 4, label: "Exaggerates the big moment", energy: 1.2 },
    { action: "think_chin", durationSec: 3.5, label: "Drops a subtle reaction", energy: 1 },
    { action: "victory_jump", durationSec: 4, label: "Hits the finale pose", energy: 1.2 }
  ];
  let cursor = 0;
  const beats: BotActingBeat[] = emergencyActions.map((item, idx) => {
    const startSec = Math.round(cursor * 10) / 10;
    cursor += item.durationSec;
    return {
      id: `fallback_${idx + 1}`,
      startSec,
      durationSec: item.durationSec,
      action: item.action,
      label: sanitizeBotClue(item.label, generated.title),
      energy: item.energy
    };
  });
  return {
    durationSeconds: 18,
    source: "local",
    startedAt: Date.now(),
    beats
  };
}

/**
 * Generates a fresh, non-deterministic 15-20 second looping 3D acting script
 * directly as custom 3D keyframe vectors + motion waves using Groq / Grok.
 */
export async function generateBotActingScript(
  generated: GeneratedPrompt,
  options: { easy?: boolean } = {}
): Promise<BotActingScript> {
  const easy = options.easy !== false;
  if (isGrokConfigured()) {
    const source = getDirectorSource();
    try {
      const system = [
        "You are a 3D charades motion choreographer designing a VERY EASY, CRYSTAL-CLEAR, NON-DETERMINISTIC full-body acting routine for a humanoid 3D bot.",
        "Every single beat MUST be freshly invented as exact 3D unit-direction vectors in character space:",
        "- +X is the character's LEFT, -X is the character's RIGHT, +Y is UP, -Y is DOWN, +Z is FORWARD (toward camera/audience), -Z is BACK.",
        "- Spine, head, arms, hands, and legs are direction vectors [x, y, z] roughly unit-length.",
        "- hipOffset is [x, y, z] in meters: x sway (-0.16..0.16), y crouch/jump (-0.22..0.18), z lean (-0.14..0.14).",
        "- rootYaw is radians (-0.7..0.7) keeping the bot mostly facing the camera so players see the gesture clearly!",
        "- shoulderTilt (-0.35..0.35), shoulderTwist (-0.5..0.5).",
        "- fingerL / fingerR must be one of: \"open\", \"fist\", \"point\", \"relaxed\", \"pinch\".",
        easy
          ? "- motion should stay SIMPLE, SLOW, and READABLE: speed (1.2..3.2), hipBob (0..0.09), hipSway (0..0.08), armSwing (0.08..0.34), armPhase (0..3.14), spineSway (0..0.12), yawWave (0..0.18), headNod (0..0.14), jitter (0..0.03 only if shivering/laughing)."
          : "- motion drives smooth continuous animation inside that beat: speed (0.6..10), hipBob (0..0.15), hipSway (0..0.12), armSwing (0..0.5), armPhase (0..3.14), spineSway (0..0.22), yawWave (0..0.45), headNod (0..0.25), jitter (0..0.045).",
        "Return ONLY valid JSON:",
        '{"durationSeconds":18,"beats":[{"durationSec":4,"label":"simple clear gesture cue","pose":{"hipOffset":[0,0,0],"rootYaw":0,"spineDir":[0,1,0],"shoulderTilt":0,"shoulderTwist":0,"headForward":[0,0,1],"upperArmL":[0.9,0.2,0.1],"lowerArmL":[0.9,0.2,0.15],"handDirL":[0.9,0.2,0.15],"fingerL":"open","upperArmR":[-0.9,0.2,0.1],"lowerArmR":[-0.9,0.2,0.15],"handDirR":[-0.9,0.2,0.15],"fingerR":"open","upperLegL":[0.1,-0.98,0.06],"lowerLegL":[0.02,-0.99,-0.05],"upperLegR":[-0.1,-0.98,0.06],"lowerLegR":[-0.02,-0.99,-0.05]},"motion":{"speed":2.0,"hipBob":0.03,"hipSway":0.03,"armSwing":0.18,"armPhase":1.57,"spineSway":0.05,"yawWave":0.08,"headNod":0.06,"jitter":0},"energy":1.0}]}',
        "Rules:",
        "- Total durationSeconds must be between 15 and 20 seconds (loops continuously).",
        easy
          ? "- Create 4 to 5 VERY EASY, SLOW, OBVIOUS beats (3.5-4.5s each) facing the camera with big clean silhouettes so players guess fast! Avoid confusing spins or tiny subtle motions."
          : "- Create 5 to 7 VERY DISTINCT, exaggerated beats that literally act out the specific scene from beginning to end.",
        "- Make every beat label simple, clear, <= 48 chars, and helpful to guessers — while NEVER containing any word from the secret answer title."
      ].join("\n");

      const prompt = [
        `Category: ${generated.categoryLabel}`,
        `Secret Answer: ${generated.title}`,
        `Dumb Charades Acting Cue: ${generated.prompt}`,
        `Hint: ${generated.hint}`,
        `Creative variation seed: ${Date.now()}-${Math.floor(Math.random() * 9999)}`,
        easy
          ? "Choreograph an EASY, unmistakable, slow-and-clear 15-20s looping 3D acting performance!"
          : "Choreograph an unmistakable, custom 15-20s looping 3D keyframe performance for this exact scene!"
      ].join("\n");

      const parsed = await callGrokJson<{
        durationSeconds?: number;
        beats?: Array<{ durationSec?: number; label?: string; pose?: unknown; motion?: unknown; energy?: number }>;
      }>({ system, prompt, timeoutMs: 15_000, temperature: 1.0 });

      if (parsed && Array.isArray(parsed.beats) && parsed.beats.length >= 3) {
        const normalized = normalizeAiScript(parsed.beats, Number(parsed.durationSeconds) || 18, generated.title, source);
        if (normalized) {
          console.log(`[${source}-acting] Generated ${normalized.durationSeconds}s custom 3D script (${normalized.beats.length} beats) for "${generated.title}"`);
          return normalized;
        }
        console.warn(`[${source}-acting] Returned beats failed pose normalization (count=${parsed.beats.length})`);
      } else {
        console.warn(`[${source}-acting] Returned fewer than 3 beats for "${generated.title}"`);
      }
    } catch (error) {
      console.warn(`[${source}-acting] AI choreographer failed; using emergency fallback:`, error instanceof Error ? error.message : error);
    }
  }

  return buildEmergencyFallbackScript(generated);
}
