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
  fingerCurlL: FingerCurls;
  upperArmR: Vec3Tuple;
  lowerArmR: Vec3Tuple;
  handDirR: Vec3Tuple;
  fingerCurlR: FingerCurls;
  upperLegL: Vec3Tuple;
  lowerLegL: Vec3Tuple;
  upperLegR: Vec3Tuple;
  lowerLegR: Vec3Tuple;
};

const FIST: FingerCurls = [0.85, 0.92, 0.95, 0.95, 0.95];
const OPEN: FingerCurls = [0.1, 0.08, 0.08, 0.1, 0.12];
const POINT: FingerCurls = [0.7, 0.05, 0.9, 0.92, 0.92];
const RELAXED: FingerCurls = [0.22, 0.25, 0.25, 0.28, 0.3];
const SPIDER: FingerCurls = [0.05, 0.05, 0.92, 0.92, 0.05];
const PINCH: FingerCurls = [0.68, 0.65, 0.25, 0.22, 0.2];

function handShapeToCurls(shape?: BotHandShape): FingerCurls {
  switch (shape) {
    case 'open': return OPEN;
    case 'fist': return FIST;
    case 'point': return POINT;
    case 'pinch': return PINCH;
    case 'relaxed':
    default: return RELAXED;
  }
}

/** Evaluates a non-deterministic AI-generated 3D keyframe + dynamic motion wave. */
function evalAiKeyframePose(pose: BotPoseSpec, motion: BotMotionSpec | undefined, t: number, e: number): BeatPoseSpec {
  const speed = (motion?.speed ?? 2.4) * e;
  const s = Math.sin(t * speed);
  const c = Math.cos(t * speed);
  const armPhase = motion?.armPhase ?? 1.2;
  const sR = Math.sin(t * speed + armPhase);
  const jit = motion?.jitter ? Math.sin(t * 24) * motion.jitter : 0;

  const hipBob = (motion?.hipBob ?? 0.03) * Math.abs(s);
  const hipSway = (motion?.hipSway ?? 0.03) * c + jit;
  const armSwing = motion?.armSwing ?? 0.16;
  const spineSway = (motion?.spineSway ?? 0.06) * s + jit * 0.8;
  const yawWave = (motion?.yawWave ?? 0.1) * s;
  const headNod = (motion?.headNod ?? 0.08) * c;

  const hipBase = pose.hipOffset ?? [0, 0, 0];
  const spineBase = pose.spineDir ?? [0, 1, 0];
  const headBase = pose.headForward ?? [0, 0, 1];
  const uL = pose.upperArmL ?? [0.3, -0.94, 0.1];
  const lL = pose.lowerArmL ?? [0.15, -0.88, 0.4];
  const hL = pose.handDirL ?? lL;
  const uR = pose.upperArmR ?? [-0.3, -0.94, 0.1];
  const lR = pose.lowerArmR ?? [-0.15, -0.88, 0.4];
  const hR = pose.handDirR ?? lR;

  const spineDir = norm([spineBase[0] + spineSway, Math.max(0.35, spineBase[1]), spineBase[2] + 0.04 * c]);
  const headForward = norm([headBase[0] + yawWave * 0.5, headBase[1] + headNod, headBase[2]]);

  return {
    hipOffset: [hipBase[0] + hipSway, hipBase[1] + hipBob, hipBase[2]],
    rootYaw: (pose.rootYaw ?? 0) + yawWave,
    spineDir,
    shoulderTwist: (pose.shoulderTwist ?? 0) + yawWave * 0.6,
    shoulderTilt: (pose.shoulderTilt ?? 0) + spineSway * 0.9,
    headForward,
    headUp: [0, 1, 0],
    upperArmL: norm([uL[0] + armSwing * 0.35 * c, uL[1] + armSwing * 0.8 * s, uL[2] + armSwing * 0.45 * c]),
    lowerArmL: norm([lL[0] + armSwing * 0.55 * s, lL[1] + armSwing * 0.7 * s, lL[2] + armSwing * 0.5 * c]),
    handDirL: norm([hL[0] + armSwing * 0.4 * s, hL[1] + armSwing * 0.55 * s, hL[2] + armSwing * 0.4 * c]),
    fingerCurlL: handShapeToCurls(pose.fingerL),
    upperArmR: norm([uR[0] - armSwing * 0.35 * c, uR[1] + armSwing * 0.8 * sR, uR[2] + armSwing * 0.45 * Math.cos(t * speed + armPhase)]),
    lowerArmR: norm([lR[0] - armSwing * 0.55 * sR, lR[1] + armSwing * 0.7 * sR, lR[2] + armSwing * 0.5 * Math.cos(t * speed + armPhase)]),
    handDirR: norm([hR[0] - armSwing * 0.4 * sR, hR[1] + armSwing * 0.55 * sR, hR[2] + armSwing * 0.4 * Math.cos(t * speed + armPhase)]),
    fingerCurlR: handShapeToCurls(pose.fingerR),
    upperLegL: norm(pose.upperLegL ?? [0.08, -0.99, 0.06]),
    lowerLegL: norm(pose.lowerLegL ?? [0.02, -0.99, -0.05]),
    upperLegR: norm(pose.upperLegR ?? [-0.08, -0.99, 0.06]),
    lowerLegR: norm(pose.lowerLegR ?? [-0.02, -0.99, -0.05]),
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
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

function evalActionPose(action: BotActionId, t: number, e: number): BeatPoseSpec {
  const s = Math.sin(t * 2 * e);
  const s2 = Math.sin(t * 4.2 * e);
  const c = Math.cos(t * 2 * e);
  const p = basePose();

  switch (action) {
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
      p.upperLegL = [0.08, -0.85, 0.52 * s2];
      p.upperLegR = [-0.08, -0.85, -0.52 * s2];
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
      p.fingerCurlR = OPEN;
      p.upperArmL = [0.42, -0.78, -0.12];
      p.lowerArmL = [0.35, -0.5, 0.55];
      break;

    case 'salute':
      p.spineDir = [0, 1, -0.05];
      p.upperArmR = [-0.75, 0.45, 0.35];
      p.lowerArmR = [0.68, 0.72, 0.15];
      p.handDirR = [0.92, 0.22, 0.15];
      p.fingerCurlR = OPEN;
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
      p.fingerCurlR = FIST;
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

  return p;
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
    fingerCurlL: spec.fingerCurlR,
    upperArmR: flipX(spec.upperArmL),
    lowerArmR: flipX(spec.lowerArmL),
    handDirR: flipX(spec.handDirL),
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
    fingerCurlL: blendFingers(a.fingerCurlL, b.fingerCurlL),
    upperArmR: norm(lerpVec(a.upperArmR, b.upperArmR, t)),
    lowerArmR: norm(lerpVec(a.lowerArmR, b.lowerArmR, t)),
    handDirR: norm(lerpVec(a.handDirR, b.handDirR, t)),
    fingerCurlR: blendFingers(a.fingerCurlR, b.fingerCurlR),
    upperLegL: norm(lerpVec(a.upperLegL, b.upperLegL, t)),
    lowerLegL: norm(lerpVec(a.lowerLegL, b.lowerLegL, t)),
    upperLegR: norm(lerpVec(a.upperLegR, b.upperLegR, t)),
    lowerLegR: norm(lerpVec(a.lowerLegR, b.lowerLegR, t)),
  };
}

function resolveBeatPose(beat: BotActingBeat, localTime: number): BeatPoseSpec {
  const energy = beat.energy ?? 1;
  if (beat.pose) {
    const aiPose = evalAiKeyframePose(beat.pose, beat.motion, localTime, energy);
    return beat.mirror ? mirrorSpec(aiPose) : aiPose;
  }
  const raw = evalActionPose(beat.action ?? 'idle_ready', localTime, energy);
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
  const transitionSec = 0.45;
  if (timeInBeat < transitionSec) {
    const prevSpec = resolveBeatPose(prevBeat, prevBeat.durationSec);
    spec = blendSpecs(prevSpec, spec, smoothstep(0, transitionSec, timeInBeat));
  }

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
  frame.handDirL = norm(spec.handDirL);
  frame.armConfL = 1;
  frame.fingerCurlL = [...spec.fingerCurlL];
  frame.upperArmR = norm(spec.upperArmR);
  frame.lowerArmR = norm(spec.lowerArmR);
  frame.handDirR = norm(spec.handDirR);
  frame.armConfR = 1;
  frame.fingerCurlR = [...spec.fingerCurlR];
  frame.upperLegL = norm(spec.upperLegL);
  frame.lowerLegL = norm(spec.lowerLegL);
  frame.legConfL = 0.9;
  frame.upperLegR = norm(spec.upperLegR);
  frame.lowerLegR = norm(spec.lowerLegR);
  frame.legConfR = 0.9;

  return {
    frame,
    activeBeat,
    beatIndex,
    loopNumber,
    loopTime,
    loopProgress: Math.max(0, Math.min(1, loopTime / script.durationSeconds)),
  };
}
