import type { BotActingBeat, BotActingScript, BotActionId, BotHandShape, BotMotionSpec, BotPoseSpec } from '../types/game';
import type { FingerCurls, LivePoseFrame, Vec3Tuple } from '../types/pose';
import { cloneNeutralPoseFrame } from './poseRetargeter';

export type SampledBotAct = {
  frame: LivePoseFrame;
  activeBeat: BotActingBeat;
  beatIndex: number;
  loopNumber: number;
  loopTime: number;
  loopProgress: number;
};

type BeatPoseSpec = {
  hipOffset: Vec3Tuple;
  rootYaw: number;
  spineDir: Vec3Tuple;
  shoulderTwist: number;
  shoulderTilt: number;
  headForward: Vec3Tuple;
  headUp: Vec3Tuple;
  upperArmL: Vec3Tuple;
  lowerArmL: Vec3Tuple;
  handDirL: Vec3Tuple;
  handPalmL?: Vec3Tuple;
  fingerCurlL: FingerCurls;
  upperArmR: Vec3Tuple;
  lowerArmR: Vec3Tuple;
  handDirR: Vec3Tuple;
  handPalmR?: Vec3Tuple;
  fingerCurlR: FingerCurls;
  upperLegL: Vec3Tuple;
  lowerLegL: Vec3Tuple;
  upperLegR: Vec3Tuple;
  lowerLegR: Vec3Tuple;
};

const FIST: FingerCurls = [0.85, 0.92, 0.95, 0.95, 0.95];
const OPEN: FingerCurls = [0.08, 0.06, 0.06, 0.08, 0.1];
const POINT: FingerCurls = [0.7, 0.05, 0.9, 0.92, 0.92];
const RELAXED: FingerCurls = [0.22, 0.25, 0.25, 0.28, 0.3];
const SPIDER: FingerCurls = [0.05, 0.05, 0.92, 0.92, 0.05];
const PINCH: FingerCurls = [0.68, 0.65, 0.25, 0.22, 0.2];
const PEACE: FingerCurls = [0.72, 0.05, 0.06, 0.92, 0.92];
const THUMBS_UP: FingerCurls = [0.04, 0.9, 0.92, 0.92, 0.92];
const GUN: FingerCurls = [0.05, 0.05, 0.92, 0.92, 0.92];
const CALL_ME: FingerCurls = [0.05, 0.9, 0.92, 0.92, 0.05];
const FLAT: FingerCurls = [0.15, 0.05, 0.05, 0.05, 0.06];

function handShapeToCurls(shape?: BotHandShape): FingerCurls {
  switch (shape) {
    case 'open': return OPEN;
    case 'fist': return FIST;
    case 'point': return POINT;
    case 'pinch': return PINCH;
    case 'peace': return PEACE;
    case 'thumbs_up': return THUMBS_UP;
    case 'spider': return SPIDER;
    case 'gun': return GUN;
    case 'call_me': return CALL_ME;
    case 'flat': return FLAT;
    case 'relaxed':
    default: return RELAXED;
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function norm(v: Vec3Tuple): Vec3Tuple {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function lerpVec(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function crossLen(a: Vec3Tuple, b: Vec3Tuple): number {
  const cx = a[1] * b[2] - a[2] * b[1];
  const cy = a[2] * b[0] - a[0] * b[2];
  const cz = a[0] * b[1] - a[1] * b[0];
  return Math.hypot(cx, cy, cz);
}

/** Ensures handPalm (index-to-pinky edge) is never collinear with handDir so wrist alignment stays stable. */
function safeHandEdge(handDir: Vec3Tuple, explicit?: Vec3Tuple, side: 1 | -1 = 1): Vec3Tuple {
  const dir = norm(handDir);
  if (explicit && crossLen(dir, explicit) > 0.22) {
    return norm(explicit);
  }
  const candidates: Vec3Tuple[] = [
    [-side, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  let best = candidates[0]!;
  let bestCross = -1;
  for (const cand of candidates) {
    const c = crossLen(dir, cand);
    if (c > bestCross) {
      bestCross = c;
      best = cand;
    }
  }
  return norm(best);
}

/** Evaluates a non-deterministic AI-generated 3D keyframe + dynamic motion wave. */
function evalAiKeyframePose(pose: BotPoseSpec, motion: BotMotionSpec | undefined, t: number, e: number): BeatPoseSpec {
  const amp = clamp(motion?.amplitude ?? 1, 0.4, 1.8);
  const speed = (motion?.speed ?? 2.2) * e;
  const s = Math.sin(t * speed);
  const c = Math.cos(t * speed);
  const armPhase = motion?.armPhase ?? 1.2;
  const sR = Math.sin(t * speed + armPhase);
  const cR = Math.cos(t * speed + armPhase);
  const jit = motion?.jitter ? Math.sin(t * 24) * motion.jitter : 0;

  const hipBob = (motion?.hipBob ?? 0.03) * Math.abs(s) * amp;
  const hipSway = (motion?.hipSway ?? 0.03) * c * amp + jit;
  const armSwing = (motion?.armSwing ?? 0.16) * amp;
  const spineSway = (motion?.spineSway ?? 0.06) * s * amp + jit * 0.8;
  const yawWave = (motion?.yawWave ?? 0.1) * s * amp;
  const headNod = (motion?.headNod ?? 0.08) * c * amp;
  const legSwing = (motion?.legSwing ?? (hipBob > 0.04 ? 0.18 : 0.06)) * amp;

  const hipBase = pose.hipOffset ?? [0, 0, 0];
  const spineBase = pose.spineDir ?? [0, 1, 0];
  const headBase = pose.headForward ?? [0, 0, 1];
  const uL = pose.upperArmL ?? [0.3, -0.94, 0.1];
  const lL = pose.lowerArmL ?? [0.15, -0.88, 0.4];
  const hL = pose.handDirL ?? lL;
  const uR = pose.upperArmR ?? [-0.3, -0.94, 0.1];
  const lR = pose.lowerArmR ?? [-0.15, -0.88, 0.4];
  const hR = pose.handDirR ?? lR;
  const ulL = pose.upperLegL ?? [0.08, -0.99, 0.06];
  const llL = pose.lowerLegL ?? [0.02, -0.99, -0.05];
  const ulR = pose.upperLegR ?? [-0.08, -0.99, 0.06];
  const llR = pose.lowerLegR ?? [-0.02, -0.99, -0.05];

  const spineDir = norm([spineBase[0] + spineSway, Math.max(0.35, spineBase[1]), spineBase[2] + 0.04 * c]);
  const headForward = norm([headBase[0] + yawWave * 0.5, headBase[1] + headNod, headBase[2]]);
  const stepL = Math.max(0, s);
  const stepR = Math.max(0, -s);

  return {
    hipOffset: [hipBase[0] + hipSway, hipBase[1] + hipBob, hipBase[2]],
    rootYaw: (pose.rootYaw ?? 0) + yawWave,
    spineDir,
    shoulderTwist: (pose.shoulderTwist ?? 0) + yawWave * 0.6,
    shoulderTilt: (pose.shoulderTilt ?? 0) + spineSway * 0.9,
    headForward,
    headUp: norm(pose.headUp ?? [0, 1, 0]),
    upperArmL: norm([uL[0] + armSwing * 0.35 * c, uL[1] + armSwing * 0.8 * s, uL[2] + armSwing * 0.45 * c]),
    lowerArmL: norm([lL[0] + armSwing * 0.55 * s, lL[1] + armSwing * 0.7 * s, lL[2] + armSwing * 0.5 * c]),
    handDirL: norm([hL[0] + armSwing * 0.4 * s, hL[1] + armSwing * 0.55 * s, hL[2] + armSwing * 0.4 * c]),
    handPalmL: pose.palmL ? norm(pose.palmL) : undefined,
    fingerCurlL: handShapeToCurls(pose.fingerL),
    upperArmR: norm([uR[0] - armSwing * 0.35 * cR, uR[1] + armSwing * 0.8 * sR, uR[2] + armSwing * 0.45 * cR]),
    lowerArmR: norm([lR[0] - armSwing * 0.55 * sR, lR[1] + armSwing * 0.7 * sR, lR[2] + armSwing * 0.5 * cR]),
    handDirR: norm([hR[0] - armSwing * 0.4 * sR, hR[1] + armSwing * 0.55 * sR, hR[2] + armSwing * 0.4 * cR]),
    handPalmR: pose.palmR ? norm(pose.palmR) : undefined,
    fingerCurlR: handShapeToCurls(pose.fingerR),
    upperLegL: norm([ulL[0], ulL[1], ulL[2] + legSwing * stepL]),
    lowerLegL: norm([llL[0], llL[1], llL[2] - legSwing * 0.9 * stepL]),
    upperLegR: norm([ulR[0], ulR[1], ulR[2] + legSwing * stepR]),
    lowerLegR: norm([llR[0], llR[1], llR[2] - legSwing * 0.9 * stepR]),
  };
}

function basePose(): BeatPoseSpec {
  return {
    hipOffset: [0, 0, 0],
    rootYaw: 0,
    spineDir: [0, 1, 0],
    shoulderTwist: 0,
    shoulderTilt: 0,
    headForward: [0, 0, 1],
    headUp: [0, 1, 0],
    upperArmL: [0.28, -0.94, 0.08],
    lowerArmL: [0.12, -0.92, 0.35],
    handDirL: [0.08, -0.9, 0.42],
    fingerCurlL: RELAXED,
    upperArmR: [-0.28, -0.94, 0.08],
    lowerArmR: [-0.12, -0.92, 0.35],
    handDirR: [-0.08, -0.9, 0.42],
    fingerCurlR: RELAXED,
    upperLegL: [0.06, -0.99, 0.04],
    lowerLegL: [0.02, -0.99, -0.05],
    upperLegR: [-0.06, -0.99, 0.04],
    lowerLegR: [-0.02, -0.99, -0.05],
  };
}

function applyMotionAndOverrides(spec: BeatPoseSpec, motion: BotMotionSpec | undefined, poseOverride: BotPoseSpec | undefined, t: number): BeatPoseSpec {
  if (!motion && !poseOverride) return spec;

  let out = spec;
  if (motion) {
    const spd = clamp(motion.speed ?? 2.2, 0.6, 8);
    const amp = clamp(motion.amplitude ?? 1, 0.5, 1.6);
    const s = Math.sin(t * spd);
    const c = Math.cos(t * spd);
    out = {
      ...out,
      hipOffset: [
        out.hipOffset[0] + (motion.hipSway ?? 0) * c * amp,
        out.hipOffset[1] + (motion.hipBob ?? 0) * Math.abs(s) * amp,
        out.hipOffset[2],
      ],
      rootYaw: out.rootYaw + (motion.yawWave ?? 0) * s * amp,
      spineDir: norm([
        out.spineDir[0] + (motion.spineSway ?? 0) * s * amp,
        out.spineDir[1],
        out.spineDir[2],
      ]),
      headForward: norm([
        out.headForward[0],
        out.headForward[1] + (motion.headNod ?? 0) * c * amp,
        out.headForward[2],
      ]),
    };
  }

  if (poseOverride) {
    out = {
      ...out,
      ...(poseOverride.hipOffset ? { hipOffset: poseOverride.hipOffset } : {}),
      ...(poseOverride.rootYaw !== undefined ? { rootYaw: poseOverride.rootYaw } : {}),
      ...(poseOverride.spineDir ? { spineDir: norm(poseOverride.spineDir) } : {}),
      ...(poseOverride.shoulderTwist !== undefined ? { shoulderTwist: poseOverride.shoulderTwist } : {}),
      ...(poseOverride.shoulderTilt !== undefined ? { shoulderTilt: poseOverride.shoulderTilt } : {}),
      ...(poseOverride.headForward ? { headForward: norm(poseOverride.headForward) } : {}),
      ...(poseOverride.headUp ? { headUp: norm(poseOverride.headUp) } : {}),
      ...(poseOverride.fingerL ? { fingerCurlL: handShapeToCurls(poseOverride.fingerL) } : {}),
      ...(poseOverride.fingerR ? { fingerCurlR: handShapeToCurls(poseOverride.fingerR) } : {}),
      ...(poseOverride.palmL ? { handPalmL: norm(poseOverride.palmL) } : {}),
      ...(poseOverride.palmR ? { handPalmR: norm(poseOverride.palmR) } : {}),
    };
  }

  return out;
}

function evalActionPose(action: BotActionId, rawT: number, e: number, motion?: BotMotionSpec): BeatPoseSpec {
  const speedScale = motion?.speed ? clamp(motion.speed / 2.2, 0.65, 1.85) : 1;
  const amp = clamp(motion?.amplitude ?? 1, 0.6, 1.5);
  const t = rawT * speedScale;
  const s = Math.sin(t * 2 * e);
  const s2 = Math.sin(t * 4.2 * e);
  const c = Math.cos(t * 2 * e);
  const p = basePose();

  switch (action) {
    // =========================================================================
    // SIGNATURE HOOK STEPS (Crystal-clear iconic poses & dance hooks)
    // =========================================================================

    case 'hook_srk_arms':
      // Classic Shah Rukh Khan / DDLJ wide-open romantic arms + gentle head tilt + chest sway
      p.hipOffset = [0.03 * s, 0.02 * Math.abs(c), 0.02];
      p.rootYaw = 0.16 * s;
      p.spineDir = [0.05 * s, 0.96, -0.18];
      p.shoulderTilt = 0.08 * s;
      p.headForward = [0.14 * s, 0.24, 0.96];
      p.headUp = [0.22, 0.97, 0];
      p.upperArmL = [0.98, 0.2 + 0.08 * amp * c, 0.08];
      p.lowerArmL = [0.98, 0.24 + 0.08 * amp * c, 0.12];
      p.handDirL = [0.96, 0.28, 0.16];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.98, 0.2 + 0.08 * amp * c, 0.08];
      p.lowerArmR = [-0.98, 0.24 + 0.08 * amp * c, 0.12];
      p.handDirR = [-0.96, 0.28, 0.16];
      p.fingerCurlR = OPEN;
      break;

    case 'hook_pushpa_chin': {
      // Pushpa iconic "Jhukega nahi" chin/beard back-of-hand swipe + tilted shoulder swagger
      const swipe = Math.sin(t * 2.5 * e);
      const lift = smoothstep(-0.3, 0.8, swipe);
      p.hipOffset = [0.04, -0.04, 0];
      p.rootYaw = -0.22 + 0.08 * s;
      p.shoulderTilt = -0.26;
      p.spineDir = [-0.1, 0.96, -0.06];
      p.headForward = [0.22, 0.14 + 0.08 * lift, 0.96];
      p.upperArmR = [-0.35 - 0.35 * lift, 0.18 + 0.2 * lift, 0.85];
      p.lowerArmR = [0.55 - 0.85 * lift, 0.72, 0.32 + 0.45 * lift];
      p.handDirR = [0.2 - 0.75 * lift, 0.65 - 0.4 * lift, 0.5 + 0.35 * lift];
      p.fingerCurlR = FLAT;
      p.upperArmL = [0.35, -0.9, 0.12];
      p.lowerArmL = [0.2, -0.82, 0.3];
      p.upperLegL = [0.14, -0.96, 0.1];
      p.upperLegR = [-0.14, -0.96, -0.08];
      break;
    }

    case 'hook_naatu_naatu': {
      // Naatu Naatu alternating fast heel-kick bounce while gripping imaginary suspenders
      const step = Math.sin(t * 6.5 * e);
      const kickL = Math.max(0, step);
      const kickR = Math.max(0, -step);
      p.hipOffset = [0.05 * step, -0.08 + 0.1 * Math.abs(step), 0];
      p.rootYaw = 0.2 * step;
      p.spineDir = [0.08 * step, 0.97, 0.12];
      p.shoulderTilt = 0.15 * step;
      p.headForward = [-0.1 * step, 0.08 + 0.1 * Math.abs(step), 0.98];
      p.upperArmL = [0.48, -0.35, 0.65];
      p.lowerArmL = [-0.55, 0.48 + 0.12 * Math.abs(step), 0.62];
      p.handDirL = [-0.4, 0.6, 0.6];
      p.fingerCurlL = PINCH;
      p.upperArmR = [-0.48, -0.35, 0.65];
      p.lowerArmR = [0.55, 0.48 + 0.12 * Math.abs(step), 0.62];
      p.handDirR = [0.4, 0.6, 0.6];
      p.fingerCurlR = PINCH;
      p.upperLegL = [0.16, -0.68 + 0.2 * kickL, 0.58 * kickL];
      p.lowerLegL = [0.04, -0.85, -0.45 * kickL + 0.25 * kickR];
      p.upperLegR = [-0.16, -0.68 + 0.2 * kickR, 0.58 * kickR];
      p.lowerLegR = [-0.04, -0.85, -0.45 * kickR + 0.25 * kickL];
      break;
    }

    case 'hook_gangnam': {
      // Gangnam Style crossed-wrists horse bounce + lasso spin
      const bounce = Math.abs(Math.sin(t * 5.6 * e));
      const lassoPhase = (t * 0.45) % 1 > 0.62;
      p.hipOffset = [0.06 * s, -0.1 + 0.12 * bounce, 0.04];
      p.spineDir = [0.06 * s, 0.96, 0.14];
      p.headForward = [0.08 * s, 0.08 + 0.12 * bounce, 0.98];
      if (lassoPhase) {
        const spin = t * 10 * e;
        p.upperArmR = [-0.65, 0.72, 0.2];
        p.lowerArmR = [-0.25 + 0.45 * Math.cos(spin), 0.92, 0.25 + 0.45 * Math.sin(spin)];
        p.handDirR = [-0.2, 0.95, 0.2];
        p.fingerCurlR = FIST;
        p.upperArmL = [0.28, -0.25, 0.85];
        p.lowerArmL = [-0.55, 0.2, 0.78];
        p.fingerCurlL = FIST;
      } else {
        p.upperArmL = [0.25, -0.28, 0.88];
        p.lowerArmL = [-0.55, 0.16 + 0.22 * bounce, 0.78];
        p.handDirL = [-0.6, 0.2, 0.72];
        p.fingerCurlL = FIST;
        p.upperArmR = [-0.25, -0.28, 0.88];
        p.lowerArmR = [0.55, 0.16 + 0.22 * bounce, 0.78];
        p.handDirR = [0.6, 0.2, 0.72];
        p.fingerCurlR = FIST;
      }
      p.upperLegL = [0.34, -0.82, 0.38];
      p.lowerLegL = [0.08, -0.94, -0.3];
      p.upperLegR = [-0.34, -0.82, 0.38];
      p.lowerLegR = [-0.08, -0.94, -0.3];
      break;
    }

    case 'hook_moonwalk': {
      // Michael Jackson hat tip + collar grab + smooth alternating backward glide steps
      const glide = Math.sin(t * 3.4 * e);
      const stepL = Math.max(0, glide);
      const stepR = Math.max(0, -glide);
      p.rootYaw = -0.35;
      p.hipOffset = [0, -0.05 + 0.03 * Math.abs(glide), -0.06 * Math.abs(Math.sin(t * 1.7))];
      p.spineDir = [0.04, 0.94, 0.24];
      p.headForward = [0.22, -0.06, 0.97];
      p.upperArmR = [-0.45, 0.45, 0.72];
      p.lowerArmR = [0.48, 0.78, 0.3];
      p.handDirR = [0.65, 0.6, 0.35];
      p.fingerCurlR = PINCH;
      p.upperArmL = [0.42, -0.65 + 0.25 * glide, -0.28 - 0.25 * glide];
      p.lowerArmL = [0.28, -0.45, -0.55];
      p.fingerCurlL = RELAXED;
      p.upperLegL = [0.06, -0.86, 0.46 * stepL - 0.28 * stepR];
      p.lowerLegL = [0.02, -0.9, -0.48 * stepL];
      p.upperLegR = [-0.06, -0.86, 0.46 * stepR - 0.28 * stepL];
      p.lowerLegR = [-0.02, -0.9, -0.48 * stepR];
      break;
    }

    case 'hook_lungi_dance': {
      // Hold imaginary lungi tucked at knees + rhythmic knee hop step
      const hop = Math.sin(t * 5.2 * e);
      p.hipOffset = [0.08 * hop, -0.09 + 0.09 * Math.abs(hop), 0];
      p.rootYaw = 0.2 * hop;
      p.spineDir = [0.1 * hop, 0.92, 0.24];
      p.headForward = [-0.12 * hop, 0.08, 0.98];
      p.upperArmL = [0.38, -0.78, 0.48];
      p.lowerArmL = [0.18, -0.45 + 0.25 * Math.abs(hop), 0.78];
      p.fingerCurlL = PINCH;
      p.upperArmR = [-0.38, -0.78, 0.48];
      p.lowerArmR = [-0.18, -0.45 + 0.25 * Math.abs(hop), 0.78];
      p.fingerCurlR = PINCH;
      p.upperLegL = [0.22, -0.8, 0.42 + 0.2 * Math.max(0, hop)];
      p.lowerLegL = [0.05, -0.88, -0.45];
      p.upperLegR = [-0.22, -0.8, 0.42 + 0.2 * Math.max(0, -hop)];
      p.lowerLegR = [-0.05, -0.88, -0.45];
      break;
    }

    case 'hook_kala_chashma': {
      // Put on dark shades + big cool shoulder-pop groove
      const phase = (t * 0.45) % 1;
      const pop = Math.sin(t * 5.4 * e);
      p.hipOffset = [0.07 * pop, -0.03 + 0.05 * Math.abs(pop), 0];
      p.rootYaw = 0.18 * pop;
      p.shoulderTilt = 0.28 * pop;
      p.spineDir = [0.12 * pop, 0.96, -0.08];
      p.headForward = [0.18 * s, 0.16, 0.97];
      if (phase < 0.35) {
        // Slide shades onto nose with both hands
        p.upperArmL = [0.42, 0.35, 0.82];
        p.lowerArmL = [-0.45, 0.78, 0.35];
        p.fingerCurlL = PINCH;
        p.upperArmR = [-0.42, 0.35, 0.82];
        p.lowerArmR = [0.45, 0.78, 0.35];
        p.fingerCurlR = PINCH;
      } else {
        // Big shoulder pop dance with pointing / cool hands
        p.upperArmL = [0.68, -0.25 + 0.35 * pop, 0.55];
        p.lowerArmL = [0.32, 0.55 + 0.25 * pop, 0.65];
        p.fingerCurlL = POINT;
        p.upperArmR = [-0.68, -0.25 - 0.35 * pop, 0.55];
        p.lowerArmR = [-0.32, 0.55 - 0.25 * pop, 0.65];
        p.fingerCurlR = POINT;
      }
      p.upperLegL = [0.15, -0.94, 0.2 * Math.max(0, pop)];
      p.upperLegR = [-0.15, -0.94, 0.2 * Math.max(0, -pop)];
      break;
    }

    case 'hook_chaiyya': {
      // Train-top balance step: outstretched swaying arms + graceful opposite hip & step groove
      const sway = Math.sin(t * 3.8 * e);
      p.hipOffset = [0.12 * sway, -0.04 + 0.06 * Math.abs(Math.cos(t * 3.8 * e)), 0];
      p.rootYaw = 0.22 * sway;
      p.shoulderTilt = -0.24 * sway;
      p.spineDir = [0.16 * sway, 0.96, 0.08];
      p.headForward = [-0.18 * sway, 0.12, 0.97];
      p.upperArmL = [0.92, 0.24 - 0.28 * sway, 0.18];
      p.lowerArmL = [0.82, 0.42 - 0.25 * sway, 0.28];
      p.handDirL = [0.7, 0.55, 0.3];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.92, 0.24 + 0.28 * sway, 0.18];
      p.lowerArmR = [-0.82, 0.42 + 0.25 * sway, 0.28];
      p.handDirR = [-0.7, 0.55, 0.3];
      p.fingerCurlR = OPEN;
      p.upperLegL = [0.12, -0.9, 0.32 * Math.max(0, sway)];
      p.upperLegR = [-0.12, -0.9, 0.32 * Math.max(0, -sway)];
      break;
    }

    case 'hook_rajini_shades': {
      // Flip sunglasses upward -> catch on nose -> cool swagger point
      const cycle = (t * 0.42) % 1;
      p.hipOffset = [0.03 * s, -0.02, 0];
      p.rootYaw = -0.15 + 0.1 * s;
      if (cycle < 0.3) {
        const flip = smoothstep(0, 0.3, cycle);
        p.headForward = [0.1, 0.28 * flip, 0.95];
        p.upperArmR = [-0.32, 0.05 + 0.45 * flip, 0.88];
        p.lowerArmR = [-0.12, 0.5 + 0.45 * flip, 0.65];
        p.fingerCurlR = PINCH;
      } else if (cycle < 0.58) {
        const catchT = smoothstep(0.3, 0.58, cycle);
        p.headForward = [0.1, 0.28 * (1 - catchT) + 0.12, 0.96];
        p.upperArmR = [-0.38, 0.42, 0.8];
        p.lowerArmR = [0.48 * catchT, 0.82, 0.3];
        p.fingerCurlR = PINCH;
      } else {
        p.headForward = [0.12, 0.14, 0.98];
        p.shoulderTilt = -0.14;
        p.upperArmR = [-0.22, 0.18, 0.94];
        p.lowerArmR = [-0.08, 0.15, 0.98];
        p.handDirR = [0, 0.15, 1];
        p.fingerCurlR = GUN;
        p.upperArmL = [0.45, -0.78, -0.15];
        p.lowerArmL = [0.18, -0.25, 0.72];
        p.fingerCurlL = FIST;
      }
      break;
    }

    case 'hook_salman_belt': {
      // Tuck shades behind collar + bicep/bracelet flex + shoulder bounce
      const bounce = Math.sin(t * 4.8 * e);
      p.hipOffset = [0.06 * bounce, -0.04 + 0.05 * Math.abs(bounce), 0];
      p.shoulderTilt = 0.18 * bounce;
      p.shoulderTwist = 0.15 * bounce;
      p.upperArmR = [-0.72, 0.25 + 0.15 * bounce, 0.52];
      p.lowerArmR = [0.35, 0.82, 0.35];
      p.fingerCurlR = FIST;
      p.upperArmL = [0.65, -0.35 + 0.2 * bounce, 0.55];
      p.lowerArmL = [-0.55, 0.45, 0.65];
      p.fingerCurlL = FIST;
      p.upperLegL = [0.18, -0.94, 0.12];
      p.upperLegR = [-0.18, -0.94, 0.12];
      break;
    }

    case 'hook_hrithik_wave': {
      // Crisp chest/shoulder isolation wave + thumb-out signature wave step
      const wave = Math.sin(t * 4.2 * e);
      p.hipOffset = [0.08 * wave, -0.03 + 0.04 * Math.abs(wave), 0];
      p.rootYaw = 0.22 * wave;
      p.shoulderTwist = -0.32 * wave;
      p.shoulderTilt = 0.22 * Math.cos(t * 4.2 * e);
      p.spineDir = [0.14 * wave, 0.96, 0.08];
      p.upperArmR = [-0.75, 0.45 + 0.22 * wave, 0.38];
      p.lowerArmR = [-0.25 + 0.45 * wave, 0.85, 0.28];
      p.handDirR = [-0.2 + 0.4 * wave, 0.9, 0.25];
      p.fingerCurlR = THUMBS_UP;
      p.upperArmL = [0.55, -0.45, 0.55];
      p.lowerArmL = [-0.5, 0.15, 0.78];
      p.fingerCurlL = OPEN;
      break;
    }

    case 'hook_kajra_re': {
      // Outline big eyes with fingers + graceful wrist twirl
      const twirl = Math.sin(t * 3.8 * e);
      p.hipOffset = [0.06 * twirl, -0.03, 0];
      p.rootYaw = 0.22 * twirl;
      p.shoulderTilt = 0.12 * twirl;
      p.headForward = [-0.2 * twirl, 0.06, 0.97];
      p.upperArmR = [-0.45, 0.38, 0.78];
      p.lowerArmR = [0.52, 0.78 + 0.12 * twirl, 0.28];
      p.handDirR = [0.3, 0.85, 0.35];
      p.fingerCurlR = PINCH;
      p.upperArmL = [0.68, -0.32 + 0.25 * twirl, 0.52];
      p.lowerArmL = [0.22, 0.65, 0.62];
      p.fingerCurlL = OPEN;
      break;
    }

    case 'hook_bhangra': {
      // High-energy Punjabi bhangra: alternating high knees + raised twisting open palms!
      const beat = Math.sin(t * 6.0 * e);
      const liftL = Math.max(0, beat);
      const liftR = Math.max(0, -beat);
      p.hipOffset = [0.06 * beat, -0.03 + 0.12 * Math.abs(beat), 0];
      p.shoulderTilt = 0.2 * beat;
      p.spineDir = [0.1 * beat, 0.97, -0.05];
      p.headForward = [-0.12 * beat, 0.18, 0.97];
      p.upperArmL = [0.65, 0.72 + 0.15 * beat, 0.15];
      p.lowerArmL = [0.25 + 0.28 * beat, 0.92, 0.18];
      p.handDirL = [0.15 * beat, 0.96, 0.18];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.65, 0.72 - 0.15 * beat, 0.15];
      p.lowerArmR = [-0.25 + 0.28 * beat, 0.92, 0.18];
      p.handDirR = [0.15 * beat, 0.96, 0.18];
      p.fingerCurlR = OPEN;
      p.upperLegL = [0.18, -0.55 + 0.25 * liftL, 0.75 * liftL];
      p.lowerLegL = [0.05, -0.82, -0.55 * liftL];
      p.upperLegR = [-0.18, -0.55 + 0.25 * liftR, 0.75 * liftR];
      p.lowerLegR = [-0.05, -0.82, -0.55 * liftR];
      break;
    }

    case 'hook_dab_step': {
      // Alternating crisp party dab left & right
      const side = Math.sin(t * 2.4 * e) >= 0 ? 1 : -1;
      const bounce = Math.abs(Math.sin(t * 4.8 * e));
      p.hipOffset = [0.06 * side, -0.07 + 0.06 * bounce, 0];
      p.rootYaw = -0.3 * side;
      p.spineDir = [0.12 * side, 0.94, 0.18];
      p.headForward = [-0.45 * side, -0.22, 0.85];
      if (side > 0) {
        p.upperArmL = [0.85, 0.45, 0.15];
        p.lowerArmL = [0.85, 0.48, 0.15];
        p.fingerCurlL = FLAT;
        p.upperArmR = [-0.35, 0.3, 0.88];
        p.lowerArmR = [0.78, 0.45, 0.35];
        p.fingerCurlR = FLAT;
      } else {
        p.upperArmR = [-0.85, 0.45, 0.15];
        p.lowerArmR = [-0.85, 0.48, 0.15];
        p.fingerCurlR = FLAT;
        p.upperArmL = [0.35, 0.3, 0.88];
        p.lowerArmL = [-0.78, 0.45, 0.35];
        p.fingerCurlL = FLAT;
      }
      break;
    }

    case 'hook_cricket_six': {
      // Batting stance -> huge lofted bat swing -> arms straight up celebrating SIX!
      const cycle = (t * 0.4) % 1;
      if (cycle < 0.25) {
        p.hipOffset = [0, -0.08, 0];
        p.rootYaw = -0.55;
        p.spineDir = [0.1, 0.9, 0.35];
        p.headForward = [0.48, 0.05, 0.87];
        p.upperArmR = [-0.4, -0.4, 0.8];
        p.lowerArmR = [-0.15, -0.55, 0.78];
        p.fingerCurlR = FIST;
        p.upperArmL = [-0.25, -0.45, 0.82];
        p.lowerArmL = [-0.1, -0.55, 0.78];
        p.fingerCurlL = FIST;
      } else if (cycle < 0.55) {
        const sw = smoothstep(0.25, 0.55, cycle);
        p.hipOffset = [0, -0.04, 0.04];
        p.rootYaw = -0.55 + 1.25 * sw;
        p.shoulderTwist = 0.45 * sw;
        p.spineDir = [-0.12 * sw, 0.94, 0.15 - 0.25 * sw];
        p.headForward = [0.25 * (1 - sw), 0.35 * sw, 0.9];
        p.upperArmR = [-0.4 + 1.1 * sw, -0.3 + 1.05 * sw, 0.65];
        p.lowerArmR = [0.55 * sw, -0.4 + 1.1 * sw, 0.6];
        p.fingerCurlR = FIST;
        p.upperArmL = [-0.25 + 1.0 * sw, -0.35 + 1.1 * sw, 0.65];
        p.lowerArmL = [0.65 * sw, -0.4 + 1.15 * sw, 0.55];
        p.fingerCurlL = FIST;
      } else {
        // Watch ball soar + raise both arms for SIX!
        const cheer = smoothstep(0.55, 0.75, cycle);
        p.hipOffset = [0, 0.06 * cheer * Math.abs(Math.sin(t * 5)), 0];
        p.spineDir = [0, 0.98, -0.08];
        p.headForward = [0, 0.48, 0.87];
        p.upperArmL = [0.32, 0.94, 0.1];
        p.lowerArmL = [0.14, 0.98, 0.1];
        p.fingerCurlL = FIST;
        p.upperArmR = [-0.32, 0.94, 0.1];
        p.lowerArmR = [-0.14, 0.98, 0.1];
        p.fingerCurlR = FIST;
      }
      p.upperLegL = [0.18, -0.92, 0.22];
      p.upperLegR = [-0.18, -0.92, -0.15];
      break;
    }

    case 'hook_bahubali_lift': {
      // Squat deep -> hoist massive invisible boulder onto shoulder -> heroic march
      const cycle = (t * 0.36) % 1;
      if (cycle < 0.34) {
        p.hipOffset = [0, -0.24, 0.02];
        p.spineDir = [0, 0.78, 0.6];
        p.headForward = [0, 0.1, 0.99];
        p.upperArmL = [0.38, -0.68, 0.62];
        p.lowerArmL = [-0.15, -0.35, 0.88];
        p.fingerCurlL = FIST;
        p.upperArmR = [-0.38, -0.68, 0.62];
        p.lowerArmR = [0.15, -0.35, 0.88];
        p.fingerCurlR = FIST;
        p.upperLegL = [0.28, -0.64, 0.7];
        p.lowerLegL = [0.05, -0.74, -0.66];
        p.upperLegR = [-0.28, -0.64, 0.7];
        p.lowerLegR = [-0.05, -0.74, -0.66];
      } else if (cycle < 0.64) {
        const lift = smoothstep(0.34, 0.64, cycle);
        p.hipOffset = [0, -0.24 * (1 - lift), 0];
        p.spineDir = [0.08 * lift, 0.8 + 0.18 * lift, 0.55 * (1 - lift) - 0.12 * lift];
        p.headForward = [0, 0.22 * lift, 0.96];
        p.upperArmL = [0.55, -0.5 + 1.15 * lift, 0.45];
        p.lowerArmL = [0.12, 0.75, 0.35];
        p.fingerCurlL = FIST;
        p.upperArmR = [-0.55, -0.5 + 1.2 * lift, 0.45];
        p.lowerArmR = [-0.12, 0.75, 0.35];
        p.fingerCurlR = FIST;
        p.upperLegL = [0.22, -0.74 - 0.22 * lift, 0.55 * (1 - lift)];
        p.upperLegR = [-0.22, -0.74 - 0.22 * lift, 0.55 * (1 - lift)];
      } else {
        const march = Math.sin(t * 3.5 * e);
        p.hipOffset = [0.04 * march, 0.02 * Math.abs(march), 0];
        p.spineDir = [-0.08, 0.97, -0.14];
        p.headForward = [0, 0.24, 0.97];
        p.upperArmR = [-0.65, 0.65, 0.35];
        p.lowerArmR = [0.25, 0.85, 0.35];
        p.fingerCurlR = FIST;
        p.upperArmL = [0.52, 0.72, 0.32];
        p.lowerArmL = [-0.2, 0.88, 0.32];
        p.fingerCurlL = FIST;
        p.upperLegL = [0.14, -0.84, 0.42 * Math.max(0, march)];
        p.upperLegR = [-0.14, -0.84, 0.42 * Math.max(0, -march)];
      }
      break;
    }

    case 'hook_train_run': {
      // DDLJ / Chennai Express slow-motion run alongside train reaching out one hand!
      const stride = Math.sin(t * 3.2 * e);
      p.hipOffset = [0, -0.05 + 0.06 * Math.abs(stride), 0.1 + 0.05 * stride];
      p.rootYaw = -0.24;
      p.spineDir = [0.06 * stride, 0.86, 0.48];
      p.headForward = [0.12, 0.14, 0.98];
      p.upperArmR = [-0.15, 0.36 + 0.1 * stride, 0.92];
      p.lowerArmR = [-0.06, 0.3 + 0.08 * stride, 0.95];
      p.handDirR = [0, 0.25, 0.96];
      p.fingerCurlR = OPEN;
      p.upperArmL = [0.35, -0.45 - 0.25 * stride, -0.55 + 0.35 * stride];
      p.lowerArmL = [0.2, -0.1 + 0.35 * stride, 0.65];
      p.fingerCurlL = FIST;
      p.upperLegL = [0.08, -0.78, 0.6 * Math.max(0, stride) - 0.35 * Math.max(0, -stride)];
      p.lowerLegL = [0.02, -0.82, -0.55 * Math.max(0, stride)];
      p.upperLegR = [-0.08, -0.78, 0.6 * Math.max(0, -stride) - 0.35 * Math.max(0, stride)];
      p.lowerLegR = [-0.02, -0.82, -0.55 * Math.max(0, -stride)];
      break;
    }

    case 'hook_selfie_pout': {
      // Hold long selfie stick angled high + flash peace sign + tilt head for pose
      p.hipOffset = [0.06, -0.02, 0];
      p.rootYaw = -0.2;
      p.spineDir = [0.08, 0.96, -0.08];
      p.headForward = [0.22, 0.18, 0.95];
      p.headUp = [-0.18, 0.98, 0];
      p.upperArmR = [-0.42, 0.62 + 0.06 * s, 0.66];
      p.lowerArmR = [-0.32, 0.68 + 0.06 * s, 0.65];
      p.fingerCurlR = FIST;
      p.upperArmL = [0.48, 0.18, 0.84];
      p.lowerArmL = [-0.32, 0.78, 0.45];
      p.handDirL = [-0.15, 0.92, 0.32];
      p.fingerCurlL = PEACE;
      break;
    }

    case 'hook_namaste_bow': {
      // Respectful Namaste palms pressed at chest + warm gentle bow
      const dip = 0.5 + 0.5 * Math.sin(t * 2.2 * e);
      p.spineDir = [0, 1 - 0.28 * dip, 0.38 * dip];
      p.headForward = [0, -0.25 * dip, 0.96];
      p.upperArmL = [0.35, -0.45, 0.78];
      p.lowerArmL = [-0.68, 0.58, 0.42];
      p.handDirL = [-0.18, 0.92, 0.32];
      p.fingerCurlL = FLAT;
      p.upperArmR = [-0.35, -0.45, 0.78];
      p.lowerArmR = [0.68, 0.58, 0.42];
      p.handDirR = [0.18, 0.92, 0.32];
      p.fingerCurlR = FLAT;
      break;
    }

    case 'hook_towel_step': {
      // Bollywood towel-groove hook step: holding towel ends at hips/knees while swaying rhythmically
      const sway = Math.sin(t * 5.0 * e);
      p.hipOffset = [0.12 * sway, -0.07 + 0.07 * Math.abs(sway), 0];
      p.rootYaw = 0.22 * sway;
      p.spineDir = [0.12 * sway, 0.94, 0.2];
      p.upperArmL = [0.45, -0.58, 0.58];
      p.lowerArmL = [-0.28 + 0.25 * sway, -0.25, 0.85];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.45, -0.58, 0.58];
      p.lowerArmR = [0.28 + 0.25 * sway, -0.25, 0.85];
      p.fingerCurlR = FIST;
      p.upperLegL = [0.18, -0.84, 0.35 + 0.15 * sway];
      p.upperLegR = [-0.18, -0.84, 0.35 - 0.15 * sway];
      break;
    }

    // =========================================================================
    // EXPANDED EVERYDAY & CHARADES MOVEMENTS (Accurate & Readable)
    // =========================================================================

    case 'brush_teeth': {
      // Left hand squeezes/holds cup, right hand scrubs brush rapidly side-to-side right in front of mouth!
      const scrub = Math.sin(t * 13 * e);
      p.spineDir = [0.04, 0.95, 0.18];
      p.headForward = [0.08 * scrub, -0.06, 0.99];
      p.upperArmR = [-0.36, 0.22, 0.88];
      p.lowerArmR = [0.48 + 0.32 * scrub, 0.72, 0.38];
      p.handDirR = [0.65 + 0.2 * scrub, 0.55, 0.35];
      p.fingerCurlR = FIST;
      p.upperArmL = [0.35, -0.42, 0.78];
      p.lowerArmL = [-0.25, 0.35, 0.88];
      p.fingerCurlL = PINCH;
      break;
    }

    case 'fishing_cast': {
      // 3-phase: pull rod back -> cast forward -> wait -> yank & crank reel!
      const cycle = (t * 0.38) % 1;
      if (cycle < 0.25) {
        p.rootYaw = -0.35;
        p.spineDir = [0, 0.96, -0.18];
        p.upperArmR = [-0.38, 0.65, 0.52];
        p.lowerArmR = [-0.18, 0.82, 0.35];
        p.fingerCurlR = FIST;
        p.upperArmL = [0.25, -0.25, 0.85];
        p.lowerArmL = [-0.3, 0.35, 0.85];
        p.fingerCurlL = FIST;
      } else if (cycle < 0.45) {
        const cast = smoothstep(0.25, 0.45, cycle);
        p.rootYaw = -0.35 + 0.4 * cast;
        p.spineDir = [0, 0.94, -0.18 + 0.45 * cast];
        p.upperArmR = [-0.22, 0.65 - 0.55 * cast, 0.6 + 0.35 * cast];
        p.lowerArmR = [-0.1, 0.82 - 0.65 * cast, 0.5 + 0.45 * cast];
        p.fingerCurlR = FIST;
        p.upperArmL = [0.2, -0.25, 0.88];
        p.lowerArmL = [-0.25, 0.15, 0.92];
        p.fingerCurlL = FIST;
      } else if (cycle < 0.65) {
        p.spineDir = [0, 0.95, 0.15];
        p.upperArmR = [-0.18, 0.05 + 0.06 * s2, 0.95];
        p.lowerArmR = [-0.08, 0.12 + 0.06 * s2, 0.98];
        p.fingerCurlR = FIST;
        p.upperArmL = [0.32, -0.35, 0.82];
        p.lowerArmL = [-0.25, 0.15, 0.92];
        p.fingerCurlL = FIST;
      } else {
        // Big tug + crank reel with left hand!
        const crank = t * 11 * e;
        p.spineDir = [0, 0.92, -0.24];
        p.headForward = [0, 0.2, 0.96];
        p.upperArmR = [-0.25, 0.48, 0.82];
        p.lowerArmR = [-0.12, 0.65, 0.72];
        p.fingerCurlR = FIST;
        p.upperArmL = [0.28, -0.2, 0.9];
        p.lowerArmL = [-0.25 + 0.35 * Math.cos(crank), 0.25 + 0.35 * Math.sin(crank), 0.85];
        p.fingerCurlL = PINCH;
      }
      break;
    }

    case 'driving_honk': {
      // Grip steering wheel turning left/right + press horn repeatedly!
      const steer = Math.sin(t * 2.8 * e);
      const honk = (t * 0.7) % 1 > 0.65;
      p.hipOffset = [0, -0.05, 0];
      p.spineDir = [0.06 * steer, 0.95, 0.14];
      p.headForward = [0.18 * steer, 0.04, 0.98];
      p.upperArmL = [0.35, -0.25 + 0.22 * steer, 0.88];
      p.lowerArmL = [0.12, 0.22 + 0.22 * steer, 0.92];
      p.fingerCurlL = FIST;
      if (honk) {
        const push = Math.abs(Math.sin(t * 10 * e));
        p.upperArmR = [-0.28, -0.2, 0.92];
        p.lowerArmR = [0.25, 0.15, 0.85 + 0.12 * push];
        p.fingerCurlR = OPEN;
      } else {
        p.upperArmR = [-0.35, -0.25 - 0.22 * steer, 0.88];
        p.lowerArmR = [-0.12, 0.22 - 0.22 * steer, 0.92];
        p.fingerCurlR = FIST;
      }
      break;
    }

    case 'roller_coaster': {
      // Pull safety bar -> tense climb leaning back -> throw both arms straight up waving & screaming!
      const cycle = (t * 0.38) % 1;
      if (cycle < 0.35) {
        p.hipOffset = [0, -0.06, -0.04];
        p.spineDir = [0, 0.88, -0.42];
        p.headForward = [0, 0.35, 0.92];
        p.upperArmL = [0.3, 0.1, 0.88];
        p.lowerArmL = [-0.15, 0.35, 0.88];
        p.fingerCurlL = FIST;
        p.upperArmR = [-0.3, 0.1, 0.88];
        p.lowerArmR = [0.15, 0.35, 0.88];
        p.fingerCurlR = FIST;
      } else {
        const sway = Math.sin(t * 7.5 * e);
        p.hipOffset = [0.06 * sway, 0.04 * Math.abs(sway), 0];
        p.spineDir = [0.12 * sway, 0.92, -0.28];
        p.headForward = [0.15 * sway, 0.45, 0.88];
        p.upperArmL = [0.42 + 0.18 * sway, 0.9, 0.12];
        p.lowerArmL = [0.25 + 0.2 * sway, 0.95, 0.12];
        p.fingerCurlL = OPEN;
        p.upperArmR = [-0.42 + 0.18 * sway, 0.9, 0.12];
        p.lowerArmR = [-0.25 + 0.2 * sway, 0.95, 0.12];
        p.fingerCurlR = OPEN;
      }
      break;
    }

    case 'invisible_wall': {
      // Classic mime: flat palms pressing & sliding along invisible glass wall right in front
      const slideX = Math.sin(t * 2.2 * e);
      const slideY = Math.cos(t * 2.2 * e);
      p.hipOffset = [0.08 * slideX, -0.02, 0.08];
      p.spineDir = [0.08 * slideX, 0.94, 0.24];
      p.headForward = [0.15 * slideX, 0.05, 0.98];
      p.upperArmL = [0.32 + 0.18 * slideX, 0.12 + 0.15 * slideY, 0.88];
      p.lowerArmL = [0.08 + 0.12 * slideX, 0.55 + 0.18 * slideY, 0.78];
      p.handDirL = [0, 0.95, 0.28];
      p.handPalmL = [-1, 0, 0];
      p.fingerCurlL = FLAT;
      p.upperArmR = [-0.32 + 0.18 * slideX, 0.12 - 0.15 * slideY, 0.88];
      p.lowerArmR = [-0.08 + 0.12 * slideX, 0.55 - 0.18 * slideY, 0.78];
      p.handDirR = [0, 0.95, 0.28];
      p.handPalmR = [1, 0, 0];
      p.fingerCurlR = FLAT;
      break;
    }

    case 'cooking_stir': {
      // Left hand holds pan handle, right hand stirs pot in circles, periodically tastes/slurps!
      const cycle = (t * 0.42) % 1;
      if (cycle < 0.7) {
        const stir = t * 6.5 * e;
        p.spineDir = [0.04, 0.93, 0.28];
        p.headForward = [0, -0.22, 0.97];
        p.upperArmL = [0.32, -0.42, 0.8];
        p.lowerArmL = [-0.15, -0.08, 0.94];
        p.fingerCurlL = FIST;
        p.upperArmR = [-0.25, -0.22, 0.92];
        p.lowerArmR = [-0.15 + 0.42 * Math.cos(stir), -0.1, 0.82 + 0.22 * Math.sin(stir)];
        p.fingerCurlR = FIST;
      } else {
        // Taste spoon to mouth & nod yum!
        p.spineDir = [0, 0.96, 0.14];
        p.headForward = [0, 0.08 * s2, 0.99];
        p.upperArmR = [-0.32, 0.15, 0.9];
        p.lowerArmR = [0.45, 0.72, 0.42];
        p.fingerCurlR = PINCH;
      }
      break;
    }

    case 'sleepwalk': {
      // Zombie-like straight arms out front + stiff alternating march + droopy head
      const step = Math.sin(t * 2.8 * e);
      p.hipOffset = [0.04 * step, 0.02 * Math.abs(step), 0.04];
      p.spineDir = [0.05 * step, 0.92, 0.28];
      p.headForward = [0.06 * step, -0.24, 0.96];
      p.upperArmL = [0.16, 0.18 + 0.06 * step, 0.96];
      p.lowerArmL = [0.06, 0.14 + 0.05 * step, 0.98];
      p.handDirL = [0, -0.25, 0.96];
      p.fingerCurlL = RELAXED;
      p.upperArmR = [-0.16, 0.18 - 0.06 * step, 0.96];
      p.lowerArmR = [-0.06, 0.14 - 0.05 * step, 0.98];
      p.handDirR = [0, -0.25, 0.96];
      p.fingerCurlR = RELAXED;
      p.upperLegL = [0.06, -0.84, 0.48 * Math.max(0, step)];
      p.upperLegR = [-0.06, -0.84, 0.48 * Math.max(0, -step)];
      break;
    }

    case 'umbrella_rain': {
      // Feel raindrop -> pop umbrella overhead -> hold umbrella up while stepping over puddles
      const cycle = (t * 0.4) % 1;
      const step = Math.sin(t * 3.6 * e);
      if (cycle < 0.28) {
        p.headForward = [0.1, 0.45, 0.88];
        p.upperArmL = [0.42, -0.25, 0.86];
        p.lowerArmL = [0.22, 0.15, 0.94];
        p.handDirL = [0, 0.1, 0.99];
        p.fingerCurlL = OPEN;
      } else {
        p.hipOffset = [0.05 * step, 0.04 * Math.abs(step), 0];
        p.spineDir = [0.05 * step, 0.97, 0.08];
        p.headForward = [0.08 * step, 0.12, 0.98];
        p.upperArmR = [-0.32, 0.42, 0.82];
        p.lowerArmR = [0.12, 0.92, 0.28];
        p.fingerCurlR = FIST;
        p.upperArmL = [0.35, -0.78, 0.28];
        p.lowerArmL = [0.2, -0.65, 0.55];
        p.upperLegL = [0.1, -0.82, 0.48 * Math.max(0, step)];
        p.upperLegR = [-0.1, -0.82, 0.48 * Math.max(0, -step)];
      }
      break;
    }

    case 'swimming': {
      // Alternating freestyle swimming arm crawl + gentle torso roll
      const stroke = t * 4.4 * e;
      const sL = Math.sin(stroke);
      const cL = Math.cos(stroke);
      const sR = Math.sin(stroke + Math.PI);
      const cR = Math.cos(stroke + Math.PI);
      p.spineDir = [0.08 * sL, 0.72, 0.68];
      p.shoulderTwist = 0.42 * cL;
      p.headForward = [0.2 * sL, 0.3, 0.93];
      p.upperArmL = [0.35, 0.45 * sL, 0.75 * cL + 0.2];
      p.lowerArmL = [0.2, 0.55 * sL, 0.72 * cL + 0.25];
      p.fingerCurlL = FLAT;
      p.upperArmR = [-0.35, 0.45 * sR, 0.75 * cR + 0.2];
      p.lowerArmR = [-0.2, 0.55 * sR, 0.72 * cR + 0.25];
      p.fingerCurlR = FLAT;
      break;
    }

    case 'climbing_ladder': {
      // Alternating hand-over-hand reaching up rungs + alternating knee climbs
      const climb = t * 4.8 * e;
      const lUp = Math.sin(climb);
      const rUp = -lUp;
      p.hipOffset = [0, 0.04 * Math.abs(lUp), 0.04];
      p.spineDir = [0.06 * lUp, 0.95, 0.22];
      p.headForward = [0, 0.32, 0.94];
      p.upperArmL = [0.28, 0.42 + 0.48 * lUp, 0.58];
      p.lowerArmL = [-0.1, 0.72 + 0.22 * lUp, 0.42];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.28, 0.42 + 0.48 * rUp, 0.58];
      p.lowerArmR = [0.1, 0.72 + 0.22 * rUp, 0.42];
      p.fingerCurlR = FIST;
      p.upperLegL = [0.12, -0.68 + 0.22 * Math.max(0, lUp), 0.65 * Math.max(0, lUp)];
      p.upperLegR = [-0.12, -0.68 + 0.22 * Math.max(0, rUp), 0.65 * Math.max(0, rUp)];
      break;
    }

    case 'camera_snap': {
      // Hold imaginary camera to face, click shutter with right index, recoil slightly on flash
      const click = Math.sin(t * 3.5 * e) > 0.75;
      p.rootYaw = 0.14 * s;
      p.headForward = [0.1 * s, 0.05, 0.99];
      p.upperArmL = [0.42, 0.28, 0.85];
      p.lowerArmL = [-0.45, 0.72, 0.48];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.42, 0.28, 0.85];
      p.lowerArmR = [0.45, 0.72 - (click ? 0.06 : 0), 0.48];
      p.fingerCurlR = click ? POINT : FIST;
      break;
    }

    case 'sleeping_snore': {
      // Hands pressed under tilted cheek + soft breathing rise/fall
      const breath = Math.sin(t * 2.4 * e);
      p.hipOffset = [0, -0.05 + 0.02 * breath, 0];
      p.spineDir = [0.16, 0.94, 0.14];
      p.headForward = [0.32, -0.18 + 0.05 * breath, 0.92];
      p.headUp = [-0.36, 0.93, 0];
      p.upperArmR = [-0.48, 0.22, 0.82];
      p.lowerArmR = [0.55, 0.76, 0.28];
      p.fingerCurlR = FLAT;
      p.upperArmL = [0.38, -0.15, 0.86];
      p.lowerArmL = [-0.55, 0.68, 0.42];
      p.fingerCurlL = FLAT;
      break;
    }

    case 'crying_drama': {
      // Dramatic Bollywood crying: fists rubbing eyes + quivering shoulders
      const sob = Math.sin(t * 10 * e);
      p.hipOffset = [0, -0.04 + 0.025 * Math.abs(sob), 0];
      p.spineDir = [0.04 * sob, 0.9, 0.34];
      p.headForward = [0.08 * sob, -0.22, 0.97];
      p.upperArmL = [0.36, 0.35, 0.86];
      p.lowerArmL = [-0.42, 0.82 + 0.1 * sob, 0.28];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.36, 0.35, 0.86];
      p.lowerArmR = [0.42, 0.82 - 0.1 * sob, 0.28];
      p.fingerCurlR = FIST;
      break;
    }

    case 'laugh_belly': {
      // Hold belly with left hand, point/wave with right while leaning back laughing
      const laugh = Math.abs(Math.sin(t * 8.5 * e));
      p.hipOffset = [0, 0.03 * laugh, -0.04];
      p.spineDir = [0.06 * s, 0.9, -0.34];
      p.headForward = [0.1 * s, 0.46, 0.88];
      p.upperArmL = [0.38, -0.58, 0.68];
      p.lowerArmL = [-0.78, -0.08, 0.56];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.25, 0.18 + 0.15 * laugh, 0.92];
      p.lowerArmR = [-0.1, 0.2 + 0.15 * laugh, 0.94];
      p.fingerCurlR = POINT;
      break;
    }

    case 'eating_slurp': {
      // Hold imaginary bowl in left hand, slurp noodles/food eagerly with right hand
      const slurp = Math.sin(t * 5.0 * e);
      p.spineDir = [0, 0.92, 0.28];
      p.headForward = [0, -0.2 + 0.28 * Math.max(0, slurp), 0.95];
      p.upperArmL = [0.32, -0.45, 0.8];
      p.lowerArmL = [-0.38, 0.15, 0.88];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.32, -0.15 + 0.38 * Math.max(0, slurp), 0.88];
      p.lowerArmR = [0.35, 0.35 + 0.52 * Math.max(0, slurp), 0.55];
      p.fingerCurlR = PINCH;
      break;
    }

    case 'singing_mic': {
      // Hold microphone close to mouth + expressive free hand gesturing passionately
      const vibe = Math.sin(t * 2.8 * e);
      p.hipOffset = [0.04 * vibe, -0.02 + 0.02 * Math.abs(vibe), 0];
      p.rootYaw = 0.15 * vibe;
      p.spineDir = [0.06 * vibe, 0.95, -0.08];
      p.headForward = [0.1 * vibe, 0.18 + 0.08 * s2, 0.97];
      p.upperArmR = [-0.35, -0.05, 0.92];
      p.lowerArmR = [0.42, 0.72, 0.48];
      p.fingerCurlR = FIST;
      p.upperArmL = [0.65, 0.12 + 0.28 * vibe, 0.65];
      p.lowerArmL = [0.35, 0.35 + 0.25 * vibe, 0.78];
      p.fingerCurlL = OPEN;
      break;
    }

    case 'dj_scratch': {
      // Left hand cupped on ear (headphone), right hand scratching turntable back & forth!
      const scratch = Math.sin(t * 11 * e);
      p.hipOffset = [0.04 * s2, -0.05 + 0.04 * Math.abs(s2), 0];
      p.spineDir = [0.06, 0.92, 0.28];
      p.headForward = [0.12, -0.08 + 0.15 * Math.abs(s2), 0.98];
      p.upperArmL = [0.45, 0.25, 0.82];
      p.lowerArmL = [-0.52, 0.78, 0.28];
      p.fingerCurlL = FLAT;
      p.upperArmR = [-0.28, -0.35, 0.88];
      p.lowerArmR = [0.22 * scratch, -0.25, 0.88 + 0.1 * scratch];
      p.fingerCurlR = OPEN;
      break;
    }

    case 'bowling_throw': {
      // Step into lunge + big underarm bowling swing & release
      const cycle = (t * 0.45) % 1;
      if (cycle < 0.4) {
        const back = smoothstep(0, 0.4, cycle);
        p.hipOffset = [0, -0.06 * back, 0];
        p.spineDir = [0, 0.92, 0.28 * back];
        p.upperArmR = [-0.24, -0.65 * (1 - back) - 0.1 * back, -0.82 * back];
        p.lowerArmR = [-0.15, -0.65 * (1 - back), -0.88 * back];
        p.fingerCurlR = FIST;
      } else {
        const fwd = smoothstep(0.4, 0.75, cycle);
        p.hipOffset = [0, -0.14 * fwd, 0.1 * fwd];
        p.spineDir = [0, 0.82, 0.55 * fwd];
        p.upperArmR = [-0.2, -0.2 + 0.65 * fwd, 0.92];
        p.lowerArmR = [-0.1, -0.1 + 0.6 * fwd, 0.94];
        p.fingerCurlR = OPEN;
        p.upperLegL = [0.12, -0.78, 0.58 * fwd];
        p.upperLegR = [-0.12, -0.86, -0.42 * fwd];
      }
      break;
    }

    case 'archery_aim': {
      // Left arm straight forward holding bow, right arm pulls string back to cheek, release!
      const cycle = (t * 0.45) % 1;
      const pull = cycle < 0.7 ? smoothstep(0, 0.5, cycle) : 1 - smoothstep(0.7, 0.85, cycle);
      p.rootYaw = 0.62;
      p.spineDir = [0, 0.98, 0.06];
      p.headForward = [-0.6, 0.06, 0.79];
      p.upperArmL = [0.78, 0.15, 0.58];
      p.lowerArmL = [0.78, 0.15, 0.58];
      p.fingerCurlL = FIST;
      p.upperArmR = [0.15 - 0.45 * pull, 0.2, 0.85 - 0.65 * pull];
      p.lowerArmR = [-0.55 + 0.25 * pull, 0.25, 0.75 - 0.55 * pull];
      p.fingerCurlR = PINCH;
      break;
    }

    case 'weight_squat': {
      // Deep squat lifting barbell -> stand tall pressing overhead
      const press = 0.5 + 0.5 * Math.sin(t * 2.2 * e);
      p.hipOffset = [0, -0.22 * (1 - press), 0];
      p.spineDir = [0, 0.86 + 0.14 * press, 0.35 * (1 - press)];
      p.upperArmL = [0.55, -0.25 + 1.15 * press, 0.32];
      p.lowerArmL = [0.18, 0.88, 0.22];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.55, -0.25 + 1.15 * press, 0.32];
      p.lowerArmR = [-0.18, 0.88, 0.22];
      p.fingerCurlR = FIST;
      p.upperLegL = [0.26, -0.68 - 0.3 * press, 0.68 * (1 - press)];
      p.lowerLegL = [0.05, -0.76 - 0.22 * press, -0.62 * (1 - press)];
      p.upperLegR = [-0.26, -0.68 - 0.3 * press, 0.68 * (1 - press)];
      p.lowerLegR = [-0.05, -0.76 - 0.22 * press, -0.62 * (1 - press)];
      break;
    }

    case 'coin_toss_villain': {
      // Hand on shoulder/collar, flip imaginary coin up with right thumb, catch & laugh!
      const cycle = (t * 0.45) % 1;
      p.rootYaw = -0.18;
      if (cycle < 0.55) {
        const flip = smoothstep(0.15, 0.45, cycle);
        p.upperArmL = [0.45, -0.65, 0.32];
        p.lowerArmL = [-0.25, 0.35, 0.72];
        p.upperArmR = [-0.3, 0.1 + 0.35 * flip, 0.88];
        p.lowerArmR = [-0.1, 0.45 + 0.45 * flip, 0.65];
        p.fingerCurlR = PINCH;
      } else {
        const laugh = Math.abs(Math.sin(t * 9 * e));
        p.spineDir = [0, 0.9, -0.35];
        p.headForward = [0, 0.5, 0.86];
        p.hipOffset = [0, 0.04 * laugh, -0.04];
        p.upperArmL = [0.55, -0.45, 0.62];
        p.lowerArmL = [-0.6, 0, 0.65];
        p.upperArmR = [-0.55, -0.45, 0.62];
        p.lowerArmR = [0.6, 0, 0.65];
      }
      break;
    }

    case 'counting_fingers': {
      // Hold up left palm & tap fingers 1-2-3-4 calmly while nodding knowingly
      const tap = Math.sin(t * 4.5 * e);
      p.spineDir = [0, 0.97, 0.1];
      p.headForward = [0.06, -0.08 + 0.1 * Math.abs(tap), 0.98];
      p.upperArmL = [0.32, -0.15, 0.9];
      p.lowerArmL = [-0.25, 0.45, 0.82];
      p.handDirL = [0, 0.85, 0.5];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.3, -0.18, 0.9];
      p.lowerArmR = [0.32 + 0.18 * tap, 0.38 + 0.18 * Math.abs(tap), 0.78];
      p.fingerCurlR = POINT;
      break;
    }

    case 'clap_cheer': {
      // Rhythmic clapping hands together at chest height + happy bounce
      const clap = Math.sin(t * 8.5 * e);
      const apart = Math.max(0, clap) * 0.42;
      p.hipOffset = [0, 0.04 * Math.abs(clap), 0];
      p.headForward = [0.06 * s, 0.12, 0.98];
      p.upperArmL = [0.32 + apart * 0.4, -0.32, 0.86];
      p.lowerArmL = [-0.62 + apart, 0.42, 0.62];
      p.handDirL = [-0.2 + apart * 0.5, 0.85, 0.4];
      p.fingerCurlL = FLAT;
      p.upperArmR = [-0.32 - apart * 0.4, -0.32, 0.86];
      p.lowerArmR = [0.62 - apart, 0.42, 0.62];
      p.handDirR = [0.2 - apart * 0.5, 0.85, 0.4];
      p.fingerCurlR = FLAT;
      break;
    }

    case 'kick_martial': {
      // Martial arts guard stance + rapid high knee kick + comical hop
      const kick = Math.max(0, Math.sin(t * 4.5 * e));
      p.hipOffset = [0, -0.05 + 0.06 * kick, 0];
      p.rootYaw = -0.32;
      p.spineDir = [0.08 * kick, 0.92, -0.22 * kick];
      p.upperArmL = [0.35, -0.15, 0.88];
      p.lowerArmL = [-0.25, 0.68, 0.62];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.35, -0.15, 0.88];
      p.lowerArmR = [0.25, 0.68, 0.62];
      p.fingerCurlR = FIST;
      p.upperLegR = [-0.14, -0.5 + 0.45 * kick, 0.86 * kick];
      p.lowerLegR = [-0.04, -0.75 + 0.3 * kick, 0.5 * kick - 0.15 * (1 - kick)];
      p.upperLegL = [0.12, -0.94, -0.12];
      break;
    }

    case 'wrestling_stance': {
      // Wide wrestler squat + grappling pull + fist pump
      const pull = Math.sin(t * 4.5 * e);
      p.hipOffset = [0.05 * pull, -0.18, 0.04];
      p.spineDir = [0.06 * pull, 0.8, 0.56];
      p.headForward = [0.08 * pull, 0.15, 0.97];
      p.upperArmL = [0.55, -0.15, 0.78];
      p.lowerArmL = [-0.35, 0.25 + 0.25 * pull, 0.85];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.55, -0.15, 0.78];
      p.lowerArmR = [0.35, 0.25 - 0.25 * pull, 0.85];
      p.fingerCurlR = FIST;
      p.upperLegL = [0.34, -0.74, 0.55];
      p.lowerLegL = [0.06, -0.82, -0.52];
      p.upperLegR = [-0.34, -0.74, 0.55];
      p.lowerLegR = [-0.06, -0.82, -0.52];
      break;
    }

    case 'typing_panic': {
      // Rapid alternating finger/wrist typing on desk + frantic head turns
      const typeL = Math.sin(t * 16 * e);
      const typeR = Math.cos(t * 16 * e);
      p.spineDir = [0.04 * s, 0.9, 0.38];
      p.headForward = [0.28 * s, -0.12, 0.94];
      p.upperArmL = [0.28, -0.35, 0.88];
      p.lowerArmL = [-0.1, -0.18 + 0.16 * typeL, 0.95];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.28, -0.35, 0.88];
      p.lowerArmR = [0.1, -0.18 + 0.16 * typeR, 0.95];
      p.fingerCurlR = OPEN;
      break;
    }

    // =========================================================================
    // EXISTING CORE CHARADES MOVEMENTS (Preserved & Polished)
    // =========================================================================

    case 'wave':
      p.spineDir = [0.06 * s, 0.99, 0.05];
      p.shoulderTilt = 0.08 * s;
      p.headForward = [0.12 * s, 0.08, 1];
      p.upperArmR = [-0.72, 0.65, 0.22];
      p.lowerArmR = [-0.35 + 0.45 * s2, 0.92, 0.22];
      p.handDirR = [-0.2 + 0.5 * s2, 0.95, 0.15];
      p.fingerCurlR = OPEN;
      p.upperArmL = [0.42, -0.82, 0.22];
      p.lowerArmL = [0.22, -0.65, 0.65];
      break;

    case 'reach_out':
      p.hipOffset = [0, -0.04 + 0.04 * Math.abs(s2), 0.12 + 0.06 * s];
      p.spineDir = [0.05 * s, 0.88, 0.45];
      p.headForward = [0, 0.12, 1];
      p.upperArmR = [-0.18, 0.32 + 0.15 * s, 0.92];
      p.lowerArmR = [-0.08, 0.25 + 0.12 * s, 0.96];
      p.handDirR = [0, 0.15, 0.98];
      p.fingerCurlR = OPEN;
      p.upperArmL = [0.42, -0.45, -0.68];
      p.lowerArmL = [0.22, -0.25, -0.85];
      p.upperLegL = [0.08, -0.85, 0.52 * Math.max(0, s2)];
      p.upperLegR = [-0.08, -0.85, 0.52 * Math.max(0, -s2)];
      break;

    case 'arms_wide':
      p.hipOffset = [0, 0.02 * s, 0.04];
      p.rootYaw = 0.22 * s;
      p.spineDir = [0.06 * s, 0.96, -0.18];
      p.headForward = [0.15 * s, 0.28, 0.95];
      p.upperArmL = [0.98, 0.18 + 0.1 * c, 0.12];
      p.lowerArmL = [0.98, 0.22 + 0.1 * c, 0.15];
      p.handDirL = [0.96, 0.25, 0.18];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.98, 0.18 + 0.1 * c, 0.12];
      p.lowerArmR = [-0.98, 0.22 + 0.1 * c, 0.15];
      p.handDirR = [-0.96, 0.25, 0.18];
      p.fingerCurlR = OPEN;
      break;

    case 'point_forward':
      p.rootYaw = -0.18;
      p.spineDir = [0.05, 0.95, 0.22];
      p.headForward = [0.08, 0.05, 1];
      p.upperArmR = [-0.12, 0.2 + 0.1 * s2, 0.96];
      p.lowerArmR = [-0.05, 0.15 + 0.1 * s2, 0.98];
      p.handDirR = [0, 0.1, 1];
      p.fingerCurlR = POINT;
      p.upperArmL = [0.55, -0.65, -0.2];
      p.lowerArmL = [0.1, -0.15, 0.8];
      p.fingerCurlL = FIST;
      break;

    case 'raise_both':
      p.hipOffset = [0, 0.04 + 0.04 * Math.abs(s2), 0];
      p.spineDir = [0.06 * s, 0.98, -0.1];
      p.headForward = [0, 0.35, 0.94];
      p.upperArmL = [0.42 + 0.15 * s, 0.9, 0.18];
      p.lowerArmL = [0.22 + 0.12 * s, 0.96, 0.15];
      p.handDirL = [0.15, 0.98, 0.12];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.42 - 0.15 * s, 0.9, 0.18];
      p.lowerArmR = [-0.22 - 0.12 * s, 0.96, 0.15];
      p.handDirR = [-0.15, 0.98, 0.12];
      p.fingerCurlR = OPEN;
      break;

    case 'stop_hand':
      p.spineDir = [0, 0.98, -0.08];
      p.headForward = [0.05 * s, 0.05, 1];
      p.upperArmR = [-0.15, 0.25, 0.95];
      p.lowerArmR = [-0.05, 0.35, 0.92];
      p.handDirR = [0, 0.98, 0.18];
      p.handPalmR = [1, 0, 0];
      p.fingerCurlR = FLAT;
      p.upperArmL = [0.42, -0.78, -0.12];
      p.lowerArmL = [0.35, -0.5, 0.55];
      break;

    case 'salute':
      p.spineDir = [0, 1, -0.05];
      p.upperArmR = [-0.75, 0.45, 0.35];
      p.lowerArmR = [0.68, 0.72, 0.15];
      p.handDirR = [0.92, 0.22, 0.15];
      p.fingerCurlR = FLAT;
      p.upperArmL = [0.18, -0.98, 0.04];
      p.lowerArmL = [0.08, -0.98, 0.08];
      break;

    case 'muscle_flex':
      p.hipOffset = [0, -0.02 + 0.02 * s2, 0];
      p.spineDir = [0, 0.98, -0.12];
      p.shoulderTwist = 0.12 * s;
      p.upperArmL = [0.96, 0.22 + 0.12 * s2, 0.12];
      p.lowerArmL = [0.12, 0.96, 0.22];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.96, 0.22 + 0.12 * s2, 0.12];
      p.lowerArmR = [-0.12, 0.96, 0.22];
      p.fingerCurlR = FIST;
      p.upperLegL = [0.22, -0.96, 0.05];
      p.upperLegR = [-0.22, -0.96, 0.05];
      break;

    case 'boxing': {
      const punch = Math.sin(t * 7.5 * e);
      const leftOut = punch > 0 ? punch : 0;
      const rightOut = punch < 0 ? -punch : 0;
      p.hipOffset = [0.04 * s2, -0.07, 0.04];
      p.rootYaw = -0.25 * punch;
      p.shoulderTwist = -0.35 * punch;
      p.spineDir = [0.06 * punch, 0.92, 0.3];
      p.upperArmL = [0.32 * (1 - leftOut), 0.18 + 0.12 * leftOut, 0.45 + 0.55 * leftOut];
      p.lowerArmL = [-0.2 * (1 - leftOut), 0.55 * (1 - leftOut) + 0.1 * leftOut, 0.65 + 0.35 * leftOut];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.32 * (1 - rightOut), 0.18 + 0.12 * rightOut, 0.45 + 0.55 * rightOut];
      p.lowerArmR = [0.2 * (1 - rightOut), 0.55 * (1 - rightOut) + 0.1 * rightOut, 0.65 + 0.35 * rightOut];
      p.fingerCurlR = FIST;
      p.upperLegL = [0.18, -0.9, 0.32];
      p.upperLegR = [-0.18, -0.9, -0.26];
      break;
    }

    case 'bat_swing': {
      const swing = Math.sin(t * 3.2 * e);
      p.rootYaw = -0.75 * swing;
      p.shoulderTwist = -0.55 * swing;
      p.spineDir = [0.12 * swing, 0.95, 0.18];
      p.headForward = [0.45 * swing, 0.08, 0.88];
      p.upperArmR = [-0.85 * Math.sign(swing || 1) * Math.abs(swing) - 0.15, 0.15, 0.72];
      p.lowerArmR = [-0.65 * swing, 0.25, 0.72];
      p.fingerCurlR = FIST;
      p.upperArmL = [-0.65 * swing + 0.22, 0.12, 0.75];
      p.lowerArmL = [-0.55 * swing, 0.18, 0.78];
      p.fingerCurlL = FIST;
      p.upperLegL = [0.2, -0.95, 0.15];
      p.upperLegR = [-0.2, -0.95, -0.15];
      break;
    }

    case 'guitar_strum':
      p.hipOffset = [0.06 * s, -0.05 + 0.04 * Math.abs(s2), 0];
      p.rootYaw = -0.28 + 0.15 * s;
      p.spineDir = [0.1 * s, 0.94, -0.15];
      p.headForward = [0.1 * s, -0.1 + 0.25 * s2, 0.95];
      p.upperArmL = [0.68, -0.18, 0.65];
      p.lowerArmL = [0.58, 0.22, 0.78];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.22, -0.55, 0.78];
      p.lowerArmR = [0.35, -0.22 + 0.45 * s2, 0.78];
      p.fingerCurlR = OPEN;
      break;

    case 'dance_groove':
      p.hipOffset = [0.1 * s, -0.04 + 0.06 * Math.abs(c), 0];
      p.rootYaw = 0.28 * s;
      p.shoulderTwist = -0.3 * s;
      p.shoulderTilt = 0.24 * s2;
      p.spineDir = [0.15 * s, 0.97, 0.1 * c];
      p.headForward = [-0.22 * s, 0.08 + 0.15 * s2, 0.96];
      p.upperArmL = [0.65, 0.35 + 0.45 * s, 0.45];
      p.lowerArmL = [0.25, 0.78, 0.55 * c];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.65, 0.35 - 0.45 * s, 0.45];
      p.lowerArmR = [-0.25, 0.78, -0.55 * c];
      p.fingerCurlR = OPEN;
      p.upperLegL = [0.15, -0.94, 0.22 * Math.max(0, s2)];
      p.upperLegR = [-0.15, -0.94, 0.22 * Math.max(0, -s2)];
      break;

    case 'disco_point':
      p.hipOffset = [0.08 * s, -0.02 + 0.05 * Math.abs(s2), 0];
      p.rootYaw = 0.25 * s;
      p.shoulderTilt = 0.22 * Math.sign(s || 1);
      p.upperArmR = [-0.72, 0.68, 0.28];
      p.lowerArmR = [-0.58, 0.78, 0.25];
      p.fingerCurlR = POINT;
      p.upperArmL = [0.42, -0.68, 0.45];
      p.lowerArmL = [-0.32, -0.25, 0.85];
      p.fingerCurlL = POINT;
      break;

    case 'horse_ride':
      p.hipOffset = [0.06 * s, -0.08 + 0.1 * Math.abs(s2), 0.04];
      p.spineDir = [0.05 * s, 0.96, 0.18];
      p.headForward = [0, 0.08 + 0.1 * s2, 0.98];
      p.upperArmL = [0.28, -0.25, 0.85];
      p.lowerArmL = [-0.38, 0.18 + 0.25 * Math.abs(s2), 0.88];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.28, -0.25, 0.85];
      p.lowerArmR = [0.38, 0.18 + 0.25 * Math.abs(s2), 0.88];
      p.fingerCurlR = FIST;
      p.upperLegL = [0.32, -0.82, 0.35 + 0.15 * s2];
      p.lowerLegL = [0.08, -0.95, -0.28];
      p.upperLegR = [-0.32, -0.82, 0.35 - 0.15 * s2];
      p.lowerLegR = [-0.08, -0.95, -0.28];
      break;

    case 'balance_walk':
      p.hipOffset = [0.14 * s, -0.02 + 0.03 * Math.abs(s2), 0];
      p.shoulderTilt = 0.28 * s;
      p.spineDir = [0.16 * s, 0.97, 0.05];
      p.upperArmL = [0.95, 0.15 - 0.35 * s, 0.15];
      p.lowerArmL = [0.92, 0.2 - 0.3 * s, 0.2];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.95, 0.15 + 0.35 * s, 0.15];
      p.lowerArmR = [-0.92, 0.2 + 0.3 * s, 0.2];
      p.fingerCurlR = OPEN;
      p.upperLegL = [0.08, -0.92, 0.28 * s2];
      p.upperLegR = [-0.08, -0.92, -0.28 * s2];
      break;

    case 'sneak':
      p.hipOffset = [0.06 * s, -0.14, 0.08];
      p.spineDir = [0.05 * s, 0.84, 0.52];
      p.headForward = [0.35 * s, 0.08, 0.92];
      p.upperArmL = [0.35, -0.45, 0.72];
      p.lowerArmL = [0.18, 0.35 + 0.15 * s2, 0.88];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.35, -0.45, 0.72];
      p.lowerArmR = [-0.18, 0.35 - 0.15 * s2, 0.88];
      p.fingerCurlR = OPEN;
      p.upperLegL = [0.1, -0.78, 0.58 + 0.18 * s2];
      p.lowerLegL = [0, -0.82, -0.52];
      p.upperLegR = [-0.1, -0.78, 0.58 - 0.18 * s2];
      p.lowerLegR = [0, -0.82, -0.52];
      break;

    case 'crouch_hide':
      p.hipOffset = [0, -0.22 + 0.02 * s, 0];
      p.spineDir = [0, 0.8, 0.58];
      p.headForward = [0.22 * s, 0.22, 0.95];
      p.upperArmL = [0.32, -0.25, 0.78];
      p.lowerArmL = [-0.45, 0.55, 0.65];
      p.upperArmR = [-0.32, -0.25, 0.78];
      p.lowerArmR = [0.45, 0.55, 0.65];
      p.upperLegL = [0.2, -0.68, 0.7];
      p.lowerLegL = [0.05, -0.72, -0.68];
      p.upperLegR = [-0.2, -0.68, 0.7];
      p.lowerLegR = [-0.05, -0.72, -0.68];
      break;

    case 'matrix_dodge': {
      const lean = 0.55 + 0.35 * Math.sin(t * 1.4 * e);
      p.hipOffset = [0, -0.18, -0.1];
      p.spineDir = [0, Math.max(0.38, 1 - lean * 0.75), -lean];
      p.headForward = [0, 0.52, 0.85];
      p.upperArmL = [0.85, 0.35, -0.28];
      p.lowerArmL = [0.75, 0.45, -0.35];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.85, 0.35, -0.28];
      p.lowerArmR = [-0.75, 0.45, -0.35];
      p.fingerCurlR = OPEN;
      p.upperLegL = [0.18, -0.76, 0.62];
      p.lowerLegL = [0, -0.82, -0.55];
      p.upperLegR = [-0.18, -0.76, 0.62];
      p.lowerLegR = [0, -0.82, -0.55];
      break;
    }

    case 'lift_heavy': {
      const lift = 0.5 + 0.5 * Math.sin(t * 1.9 * e);
      p.hipOffset = [0, -0.14 * (1 - lift), 0];
      p.spineDir = [0.04 * s2, 0.86 + 0.14 * lift, 0.25 * (1 - lift) - 0.15 * lift];
      p.headForward = [0, 0.18 * lift, 0.96];
      p.upperArmL = [0.52, -0.35 + 1.25 * lift, 0.45];
      p.lowerArmL = [0.18, 0.85, 0.25];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.52, -0.35 + 1.25 * lift, 0.45];
      p.lowerArmR = [-0.18, 0.85, 0.25];
      p.fingerCurlR = FIST;
      p.upperLegL = [0.24, -0.82 - 0.15 * lift, 0.35];
      p.upperLegR = [-0.24, -0.82 - 0.15 * lift, 0.35];
      break;
    }

    case 'shiver': {
      const jit = Math.sin(t * 18);
      p.hipOffset = [0.025 * jit, -0.06, 0];
      p.spineDir = [0.04 * jit, 0.92, 0.32];
      p.headForward = [0.06 * jit, -0.15, 0.98];
      p.upperArmL = [0.25, -0.68, 0.68];
      p.lowerArmL = [-0.88, 0.18, 0.38 + 0.08 * jit];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.25, -0.68, 0.68];
      p.lowerArmR = [0.88, 0.18, 0.38 - 0.08 * jit];
      p.fingerCurlR = FIST;
      break;
    }

    case 'facepalm':
      p.spineDir = [0, 0.92, 0.22];
      p.headForward = [0.08 * s2, -0.12, 0.98];
      p.upperArmL = [0.38, 0.35, 0.85];
      p.lowerArmL = [-0.45, 0.82, 0.25];
      p.handDirL = [-0.18, 0.96, 0.15];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.38, 0.35, 0.85];
      p.lowerArmR = [0.45, 0.82, 0.25];
      p.handDirR = [0.18, 0.96, 0.15];
      p.fingerCurlR = OPEN;
      break;

    case 'think_chin':
      p.rootYaw = 0.15 * s;
      p.spineDir = [0.04, 0.96, 0.12];
      p.headForward = [0.22 * s, -0.05, 0.96];
      p.upperArmR = [-0.22, -0.22, 0.88];
      p.lowerArmR = [0.35, 0.85, 0.32];
      p.fingerCurlR = POINT;
      p.upperArmL = [0.38, -0.55, 0.62];
      p.lowerArmL = [-0.85, 0.15, 0.45];
      break;

    case 'peek_look':
      p.rootYaw = 0.55 * s;
      p.spineDir = [0.1 * s, 0.95, 0.24];
      p.headForward = [0.45 * s, 0.08, 0.88];
      p.upperArmR = [-0.32, 0.45, 0.82];
      p.lowerArmR = [0.65, 0.62, 0.35];
      p.fingerCurlR = OPEN;
      break;

    case 'phone_call':
      p.hipOffset = [0.05 * s, -0.02, 0];
      p.rootYaw = 0.25 * s;
      p.headForward = [0.15 * s, 0.08, 0.96];
      p.upperArmR = [-0.45, 0.25, 0.82];
      p.lowerArmR = [0.58, 0.78, 0.12];
      p.fingerCurlR = CALL_ME;
      p.upperArmL = [0.55, -0.2 + 0.45 * s2, 0.68];
      p.lowerArmL = [0.28, 0.35 + 0.4 * s2, 0.78];
      p.fingerCurlL = OPEN;
      break;

    case 'scrub':
      p.spineDir = [0.06 * s2, 0.94, 0.22];
      p.headForward = [0.1 * s2, -0.08, 0.98];
      p.upperArmR = [-0.28, 0.22, 0.88];
      p.lowerArmR = [0.45 + 0.42 * Math.sin(t * 11), 0.58, 0.42];
      p.fingerCurlR = FIST;
      break;

    case 'stir_cook':
      p.spineDir = [0.05 * s, 0.92, 0.28];
      p.headForward = [0, -0.22, 0.96];
      p.upperArmR = [-0.22, -0.22, 0.92];
      p.lowerArmR = [-0.15 + 0.52 * c, -0.15, 0.82 + 0.22 * s];
      p.fingerCurlR = FIST;
      p.upperArmL = [0.35, -0.45, 0.75];
      p.lowerArmL = [-0.15, -0.12, 0.92];
      p.fingerCurlL = FIST;
      break;

    case 'shoot_web':
      p.hipOffset = [0, -0.09, 0.04];
      p.rootYaw = -0.15 + 0.3 * s;
      p.spineDir = [0, 0.9, 0.35];
      p.upperArmR = [-0.22, 0.25 + 0.2 * s2, 0.94];
      p.lowerArmR = [-0.12, 0.18 + 0.18 * s2, 0.96];
      p.handDirR = [0, 0.15, 0.98];
      p.fingerCurlR = SPIDER;
      p.upperArmL = [0.35, -0.25 + 0.35 * c, 0.82];
      p.lowerArmL = [0.22, 0.15, 0.92];
      p.fingerCurlL = SPIDER;
      p.upperLegL = [0.2, -0.82, 0.48];
      p.upperLegR = [-0.2, -0.82, -0.12];
      break;

    case 'flying':
      p.hipOffset = [0.08 * s, 0.1 + 0.05 * c, 0];
      p.spineDir = [0.12 * s, 0.75, 0.62];
      p.headForward = [0, 0.35, 0.92];
      p.upperArmR = [-0.18, 0.45, 0.88];
      p.lowerArmR = [-0.08, 0.38, 0.92];
      p.fingerCurlR = FIST;
      p.upperArmL = [0.68, -0.25, -0.62];
      p.lowerArmL = [0.55, -0.18, -0.78];
      p.fingerCurlL = OPEN;
      break;

    case 'bow': {
      const dip = 0.55 + 0.45 * Math.sin(t * 1.8 * e);
      p.spineDir = [0, 1 - 0.55 * dip, 0.65 * dip];
      p.headForward = [0, -0.42 * dip, 0.9];
      p.upperArmR = [-0.25, -0.35, 0.78];
      p.lowerArmR = [0.68, -0.08, 0.55];
      p.upperArmL = [0.68, -0.55, -0.32];
      p.lowerArmL = [0.78, -0.35, -0.42];
      break;
    }

    case 'victory_jump': {
      const hop = Math.max(0, Math.sin(t * 4.8 * e));
      p.hipOffset = [0, hop * 0.22, 0];
      p.spineDir = [0.05 * s, 0.99, -0.08];
      p.headForward = [0, 0.28, 0.95];
      p.upperArmL = [0.52, 0.82 + 0.1 * hop, 0.18];
      p.lowerArmL = [0.22, 0.96, 0.15];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.52, 0.82 + 0.1 * hop, 0.18];
      p.lowerArmR = [-0.22, 0.96, 0.15];
      p.fingerCurlR = FIST;
      break;
    }

    case 'dramatic_laugh':
      p.hipOffset = [0, 0.04 * Math.abs(Math.sin(t * 8)), -0.04];
      p.spineDir = [0.05 * s2, 0.9, -0.35];
      p.headForward = [0.08 * s2, 0.52, 0.84];
      p.upperArmL = [0.58, -0.45, 0.62];
      p.lowerArmL = [-0.65, -0.05, 0.65];
      p.fingerCurlL = FIST;
      p.upperArmR = [-0.58, -0.45, 0.62];
      p.lowerArmR = [0.65, -0.05, 0.65];
      p.fingerCurlR = FIST;
      break;

    case 'shrug':
      p.shoulderTilt = 0.1 * s;
      p.headForward = [0.22 * s, 0.05, 0.96];
      p.upperArmL = [0.62, -0.58, 0.42];
      p.lowerArmL = [0.85, 0.22, 0.42];
      p.fingerCurlL = OPEN;
      p.upperArmR = [-0.62, -0.58, 0.42];
      p.lowerArmR = [-0.85, 0.22, 0.42];
      p.fingerCurlR = OPEN;
      break;

    case 'idle_ready':
    default:
      p.hipOffset = [0.02 * s, 0.015 * c, 0];
      p.upperArmL = [0.35, -0.88, 0.22];
      p.lowerArmL = [0.18, -0.68, 0.68];
      p.upperArmR = [-0.35, -0.88, 0.22];
      p.lowerArmR = [-0.18, -0.68, 0.68];
      break;
  }

  return applyMotionAndOverrides(p, motion, undefined, t);
}

function mirrorSpec(spec: BeatPoseSpec): BeatPoseSpec {
  const flipX = (v: Vec3Tuple): Vec3Tuple => [-v[0], v[1], v[2]];
  return {
    hipOffset: flipX(spec.hipOffset),
    rootYaw: -spec.rootYaw,
    spineDir: flipX(spec.spineDir),
    shoulderTwist: -spec.shoulderTwist,
    shoulderTilt: -spec.shoulderTilt,
    headForward: flipX(spec.headForward),
    headUp: flipX(spec.headUp),
    upperArmL: flipX(spec.upperArmR),
    lowerArmL: flipX(spec.lowerArmR),
    handDirL: flipX(spec.handDirR),
    handPalmL: spec.handPalmR ? flipX(spec.handPalmR) : undefined,
    fingerCurlL: spec.fingerCurlR,
    upperArmR: flipX(spec.upperArmL),
    lowerArmR: flipX(spec.lowerArmL),
    handDirR: flipX(spec.handDirL),
    handPalmR: spec.handPalmL ? flipX(spec.handPalmL) : undefined,
    fingerCurlR: spec.fingerCurlL,
    upperLegL: flipX(spec.upperLegR),
    lowerLegL: flipX(spec.lowerLegR),
    upperLegR: flipX(spec.upperLegL),
    lowerLegR: flipX(spec.lowerLegL),
  };
}

function blendSpecs(a: BeatPoseSpec, b: BeatPoseSpec, t: number): BeatPoseSpec {
  const blendFingers = (f1: FingerCurls, f2: FingerCurls): FingerCurls => [
    f1[0] + (f2[0] - f1[0]) * t,
    f1[1] + (f2[1] - f1[1]) * t,
    f1[2] + (f2[2] - f1[2]) * t,
    f1[3] + (f2[3] - f1[3]) * t,
    f1[4] + (f2[4] - f1[4]) * t,
  ];
  const palmA_L = safeHandEdge(a.handDirL, a.handPalmL, 1);
  const palmB_L = safeHandEdge(b.handDirL, b.handPalmL, 1);
  const palmA_R = safeHandEdge(a.handDirR, a.handPalmR, -1);
  const palmB_R = safeHandEdge(b.handDirR, b.handPalmR, -1);
  return {
    hipOffset: lerpVec(a.hipOffset, b.hipOffset, t),
    rootYaw: a.rootYaw + (b.rootYaw - a.rootYaw) * t,
    spineDir: norm(lerpVec(a.spineDir, b.spineDir, t)),
    shoulderTwist: a.shoulderTwist + (b.shoulderTwist - a.shoulderTwist) * t,
    shoulderTilt: a.shoulderTilt + (b.shoulderTilt - a.shoulderTilt) * t,
    headForward: norm(lerpVec(a.headForward, b.headForward, t)),
    headUp: norm(lerpVec(a.headUp, b.headUp, t)),
    upperArmL: norm(lerpVec(a.upperArmL, b.upperArmL, t)),
    lowerArmL: norm(lerpVec(a.lowerArmL, b.lowerArmL, t)),
    handDirL: norm(lerpVec(a.handDirL, b.handDirL, t)),
    handPalmL: norm(lerpVec(palmA_L, palmB_L, t)),
    fingerCurlL: blendFingers(a.fingerCurlL, b.fingerCurlL),
    upperArmR: norm(lerpVec(a.upperArmR, b.upperArmR, t)),
    lowerArmR: norm(lerpVec(a.lowerArmR, b.lowerArmR, t)),
    handDirR: norm(lerpVec(a.handDirR, b.handDirR, t)),
    handPalmR: norm(lerpVec(palmA_R, palmB_R, t)),
    fingerCurlR: blendFingers(a.fingerCurlR, b.fingerCurlR),
    upperLegL: norm(lerpVec(a.upperLegL, b.upperLegL, t)),
    lowerLegL: norm(lerpVec(a.lowerLegL, b.lowerLegL, t)),
    upperLegR: norm(lerpVec(a.upperLegR, b.upperLegR, t)),
    lowerLegR: norm(lerpVec(a.lowerLegR, b.lowerLegR, t)),
  };
}

function resolveBeatPose(beat: BotActingBeat, localTime: number): BeatPoseSpec {
  const energy = (beat.energy ?? 1) * (beat.hookStep ? 1.08 : 1);
  let raw: BeatPoseSpec;
  if (beat.action) {
    // Flexible composition: procedural action + optional motion scaling + optional pose tweaks
    raw = evalActionPose(beat.action, localTime, energy, beat.motion);
    if (beat.pose) {
      raw = applyMotionAndOverrides(raw, undefined, beat.pose, localTime);
    }
  } else if (beat.pose) {
    raw = evalAiKeyframePose(beat.pose, beat.motion, localTime, energy);
  } else {
    raw = evalActionPose('idle_ready', localTime, energy, beat.motion);
  }
  return beat.mirror ? mirrorSpec(raw) : raw;
}

/**
 * Samples a continuous, smoothly blended 3D pose from a looping 15-20s bot acting script.
 */
export function sampleBotActingScript(script: BotActingScript, nowMs: number): SampledBotAct | null {
  if (!script.beats.length || script.durationSeconds <= 0) return null;
  const elapsedSec = Math.max(0, (nowMs - script.startedAt) / 1000);
  const loopNumber = Math.floor(elapsedSec / script.durationSeconds) + 1;
  const loopTime = elapsedSec % script.durationSeconds;

  let beatIndex = script.beats.findIndex(
    (beat) => loopTime >= beat.startSec && loopTime < beat.startSec + beat.durationSec,
  );
  if (beatIndex === -1) beatIndex = script.beats.length - 1;

  const activeBeat = script.beats[beatIndex]!;
  const prevBeat = script.beats[(beatIndex - 1 + script.beats.length) % script.beats.length]!;
  const timeInBeat = Math.max(0, loopTime - activeBeat.startSec);

  let spec = resolveBeatPose(activeBeat, timeInBeat);
  const transitionSec = Math.min(0.45, activeBeat.durationSec * 0.25);
  if (timeInBeat < transitionSec) {
    const prevSpec = resolveBeatPose(prevBeat, prevBeat.durationSec);
    spec = blendSpecs(prevSpec, spec, smoothstep(0, transitionSec, timeInBeat));
  }

  const handDirL = norm(spec.handDirL);
  const handDirR = norm(spec.handDirR);

  const frame = cloneNeutralPoseFrame();
  frame.ts = nowMs;
  frame.active = true;
  frame.confidence = 1;
  frame.rootYaw = spec.rootYaw;
  frame.hipOffset = spec.hipOffset;
  frame.spineDir = norm(spec.spineDir);
  frame.shoulderTwist = spec.shoulderTwist;
  frame.shoulderTilt = spec.shoulderTilt;
  frame.headForward = norm(spec.headForward);
  frame.headUp = norm(spec.headUp);
  frame.upperArmL = norm(spec.upperArmL);
  frame.lowerArmL = norm(spec.lowerArmL);
  frame.handDirL = handDirL;
  frame.handPalmL = safeHandEdge(handDirL, spec.handPalmL, 1);
  frame.armConfL = 1;
  frame.fingerCurlL = [...spec.fingerCurlL];
  frame.upperArmR = norm(spec.upperArmR);
  frame.lowerArmR = norm(spec.lowerArmR);
  frame.handDirR = handDirR;
  frame.handPalmR = safeHandEdge(handDirR, spec.handPalmR, -1);
  frame.armConfR = 1;
  frame.fingerCurlR = [...spec.fingerCurlR];
  frame.upperLegL = norm(spec.upperLegL);
  frame.lowerLegL = norm(spec.lowerLegL);
  frame.legConfL = 0.92;
  frame.upperLegR = norm(spec.upperLegR);
  frame.lowerLegR = norm(spec.lowerLegR);
  frame.legConfR = 0.92;

  return {
    frame,
    activeBeat,
    beatIndex,
    loopNumber,
    loopTime,
    loopProgress: Math.max(0, Math.min(1, loopTime / script.durationSeconds)),
  };
}
