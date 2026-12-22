export type Vec3Tuple = [number, number, number];

/** Curl values in [0, 1] for [thumb, index, middle, ring, pinky]. */
export type FingerCurls = [number, number, number, number, number];

export type LivePoseFrame = {
  ts: number;
  active: boolean;
  confidence: number;
  rootYaw: number;
  hipOffset: Vec3Tuple;
  spineDir: Vec3Tuple;
  shoulderTwist: number;
  shoulderTilt: number;
  headForward: Vec3Tuple;
  headUp: Vec3Tuple;
  upperArmL: Vec3Tuple;
  lowerArmL: Vec3Tuple;
  handDirL: Vec3Tuple;
  handPalmL: Vec3Tuple;
  armConfL: number;
  fingerCurlL: FingerCurls;
  upperArmR: Vec3Tuple;
  lowerArmR: Vec3Tuple;
  handDirR: Vec3Tuple;
  handPalmR: Vec3Tuple;
  armConfR: number;
  fingerCurlR: FingerCurls;
  upperLegL: Vec3Tuple;
  lowerLegL: Vec3Tuple;
  footDirL: Vec3Tuple;
  legConfL: number;
  upperLegR: Vec3Tuple;
  lowerLegR: Vec3Tuple;
  footDirR: Vec3Tuple;
  legConfR: number;
};

export type PoseEntry = {
  frame: LivePoseFrame;
  receivedAt: number;
};

export type PoseStore = {
  set: (playerId: string, frame: LivePoseFrame) => void;
  get: (playerId: string) => PoseEntry | undefined;
  clear: (playerId?: string) => void;
};

export const NEUTRAL_POSE_FRAME: LivePoseFrame = {
  ts: 0,
  active: false,
  confidence: 0,
  rootYaw: 0,
  hipOffset: [0, 0, 0],
  spineDir: [0, 1, 0],
  shoulderTwist: 0,
  shoulderTilt: 0,
  headForward: [0, 0, 1],
  headUp: [0, 1, 0],
  upperArmL: [0.22, -0.96, -0.14],
  lowerArmL: [0, -0.98, 0.19],
  handDirL: [0.06, -0.99, 0.13],
  handPalmL: [-0.02, -0.03, 1],
  armConfL: 0,
  fingerCurlL: [0.15, 0.15, 0.15, 0.15, 0.15],
  upperArmR: [-0.22, -0.96, -0.14],
  lowerArmR: [0, -0.98, 0.19],
  handDirR: [-0.06, -0.99, 0.08],
  handPalmR: [0.03, -0.09, 1],
  armConfR: 0,
  fingerCurlR: [0.15, 0.15, 0.15, 0.15, 0.15],
  upperLegL: [0.02, -0.98, 0.18],
  lowerLegL: [-0.01, -0.99, -0.12],
  footDirL: [0, 0, 1],
  legConfL: 0,
  upperLegR: [-0.02, -0.98, 0.18],
  lowerLegR: [0.01, -0.99, -0.12],
  footDirR: [0, 0, 1],
  legConfR: 0,
};

export function createPoseStore(): PoseStore {
  const entries = new Map<string, PoseEntry>();
  return {
    set(playerId, frame) {
      entries.set(playerId, { frame, receivedAt: performance.now() });
    },
    get(playerId) {
      return entries.get(playerId);
    },
    clear(playerId) {
      if (playerId) entries.delete(playerId);
      else entries.clear();
    },
  };
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function roundVec3(v: Vec3Tuple): Vec3Tuple {
  return [round3(v[0]), round3(v[1]), round3(v[2])];
}

function roundFingers(f: FingerCurls): FingerCurls {
  return [round3(f[0]), round3(f[1]), round3(f[2]), round3(f[3]), round3(f[4])];
}

/** Compact JSON payload for low-latency WebRTC DataChannel transmission. */
export function serializePoseFrame(frame: LivePoseFrame): string {
  return JSON.stringify({
    t: Math.round(frame.ts),
    a: frame.active ? 1 : 0,
    c: round3(frame.confidence),
    ry: round3(frame.rootYaw),
    ho: roundVec3(frame.hipOffset),
    sd: roundVec3(frame.spineDir),
    stw: round3(frame.shoulderTwist),
    stl: round3(frame.shoulderTilt),
    hf: roundVec3(frame.headForward),
    hu: roundVec3(frame.headUp),
    ual: roundVec3(frame.upperArmL),
    lal: roundVec3(frame.lowerArmL),
    hdl: roundVec3(frame.handDirL),
    hpl: roundVec3(frame.handPalmL),
    acl: round3(frame.armConfL),
    fcl: roundFingers(frame.fingerCurlL),
    uar: roundVec3(frame.upperArmR),
    lar: roundVec3(frame.lowerArmR),
    hdr: roundVec3(frame.handDirR),
    hpr: roundVec3(frame.handPalmR),
    acr: round3(frame.armConfR),
    fcr: roundFingers(frame.fingerCurlR),
    ull: roundVec3(frame.upperLegL),
    lll: roundVec3(frame.lowerLegL),
    fdl: roundVec3(frame.footDirL),
    lcl: round3(frame.legConfL),
    ulr: roundVec3(frame.upperLegR),
    llr: roundVec3(frame.lowerLegR),
    fdr: roundVec3(frame.footDirR),
    lcr: round3(frame.legConfR),
  });
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function readVec3(v: unknown, fallback: Vec3Tuple): Vec3Tuple {
  if (!Array.isArray(v) || v.length !== 3) return fallback;
  const x = isNum(v[0]) ? v[0] : fallback[0];
  const y = isNum(v[1]) ? v[1] : fallback[1];
  const z = isNum(v[2]) ? v[2] : fallback[2];
  return [x, y, z];
}

function readFingers(v: unknown, fallback: FingerCurls): FingerCurls {
  if (!Array.isArray(v) || v.length !== 5) return fallback;
  return [
    isNum(v[0]) ? v[0] : fallback[0],
    isNum(v[1]) ? v[1] : fallback[1],
    isNum(v[2]) ? v[2] : fallback[2],
    isNum(v[3]) ? v[3] : fallback[3],
    isNum(v[4]) ? v[4] : fallback[4],
  ];
}

export function parsePoseFrame(raw: string): LivePoseFrame | null {
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (!d || typeof d !== 'object' || !isNum(d.t)) return null;
    return {
      ts: d.t,
      active: d.a === 1,
      confidence: isNum(d.c) ? d.c : 0,
      rootYaw: isNum(d.ry) ? d.ry : 0,
      hipOffset: readVec3(d.ho, NEUTRAL_POSE_FRAME.hipOffset),
      spineDir: readVec3(d.sd, NEUTRAL_POSE_FRAME.spineDir),
      shoulderTwist: isNum(d.stw) ? d.stw : 0,
      shoulderTilt: isNum(d.stl) ? d.stl : 0,
      headForward: readVec3(d.hf, NEUTRAL_POSE_FRAME.headForward),
      headUp: readVec3(d.hu, NEUTRAL_POSE_FRAME.headUp),
      upperArmL: readVec3(d.ual, NEUTRAL_POSE_FRAME.upperArmL),
      lowerArmL: readVec3(d.lal, NEUTRAL_POSE_FRAME.lowerArmL),
      handDirL: readVec3(d.hdl, NEUTRAL_POSE_FRAME.handDirL),
      handPalmL: readVec3(d.hpl, NEUTRAL_POSE_FRAME.handPalmL),
      armConfL: isNum(d.acl) ? d.acl : 0,
      fingerCurlL: readFingers(d.fcl, NEUTRAL_POSE_FRAME.fingerCurlL),
      upperArmR: readVec3(d.uar, NEUTRAL_POSE_FRAME.upperArmR),
      lowerArmR: readVec3(d.lar, NEUTRAL_POSE_FRAME.lowerArmR),
      handDirR: readVec3(d.hdr, NEUTRAL_POSE_FRAME.handDirR),
      handPalmR: readVec3(d.hpr, NEUTRAL_POSE_FRAME.handPalmR),
      armConfR: isNum(d.acr) ? d.acr : 0,
      fingerCurlR: readFingers(d.fcr, NEUTRAL_POSE_FRAME.fingerCurlR),
      upperLegL: readVec3(d.ull, NEUTRAL_POSE_FRAME.upperLegL),
      lowerLegL: readVec3(d.lll, NEUTRAL_POSE_FRAME.lowerLegL),
      footDirL: readVec3(d.fdl, NEUTRAL_POSE_FRAME.footDirL),
      legConfL: isNum(d.lcl) ? d.lcl : 0,
      upperLegR: readVec3(d.ulr, NEUTRAL_POSE_FRAME.upperLegR),
      lowerLegR: readVec3(d.llr, NEUTRAL_POSE_FRAME.lowerLegR),
      footDirR: readVec3(d.fdr, NEUTRAL_POSE_FRAME.footDirR),
      legConfR: isNum(d.lcr) ? d.lcr : 0,
    };
  } catch {
    return null;
  }
}
