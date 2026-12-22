import type { HandLandmarkerResult, NormalizedLandmark, PoseLandmarkerResult } from '@mediapipe/tasks-vision';
import { Vector3 } from 'three';
import { NEUTRAL_POSE_FRAME, type FingerCurls, type LivePoseFrame, type Vec3Tuple } from '../types/pose';
import { OneEuroFilter, Vec3OneEuroFilter } from './oneEuroFilter';

const POSE = {
  NOSE: 0,
  LEFT_EYE: 2,
  RIGHT_EYE: 5,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

type Point3 = { x: number; y: number; z: number; visibility?: number };

function toChar(p: Point3): Vector3 {
  // MediaPipe worldLandmarks: +X is image-right (subject's left), +Y is down, +Z is away from camera.
  // Character space (facing viewer): +X is character-left, +Y is up, +Z is toward viewer.
  return new Vector3(p.x, -p.y, -p.z);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function safeUnit(v: Vector3, fallback: Vec3Tuple): Vec3Tuple {
  const len = v.length();
  if (!Number.isFinite(len) || len < 1e-5) return fallback;
  return [v.x / len, v.y / len, v.z / len];
}

function visOf(norm: NormalizedLandmark | undefined, world: Point3 | undefined): number {
  const nv = norm?.visibility ?? 1;
  const wv = world?.visibility ?? 1;
  return Math.min(nv, wv);
}

function inFrame(norm: NormalizedLandmark | undefined, maxBottom = 0.98): boolean {
  if (!norm) return false;
  return norm.x > -0.04 && norm.x < 1.04 && norm.y > -0.04 && norm.y < maxBottom;
}

function jointCurl(a: Vector3, b: Vector3, c: Vector3, d: Vector3): number {
  const v1 = b.clone().sub(a).normalize();
  const v2 = c.clone().sub(b).normalize();
  const v3 = d.clone().sub(c).normalize();
  const bend1 = clamp((1 - v1.dot(v2)) * 0.75, 0, 1);
  const bend2 = clamp((1 - v2.dot(v3)) * 0.75, 0, 1);
  return clamp(Math.max(bend1, (bend1 + bend2) * 0.6), 0, 1);
}

function extractFingerCurls(handWorld: Point3[]): FingerCurls {
  const p = (i: number) => toChar(handWorld[i]!);
  const thumbV1 = p(2).sub(p(1)).normalize();
  const thumbV2 = p(4).sub(p(3)).normalize();
  const thumbTipToPinky = p(4).distanceTo(p(17));
  const palmWidth = Math.max(0.04, p(5).distanceTo(p(17)));
  const thumbCurl = clamp(Math.max((1 - thumbV1.dot(thumbV2)) * 0.85, 1 - thumbTipToPinky / (palmWidth * 1.35)), 0, 1);

  return [
    thumbCurl,
    jointCurl(p(5), p(6), p(7), p(8)),
    jointCurl(p(9), p(10), p(11), p(12)),
    jointCurl(p(13), p(14), p(15), p(16)),
    jointCurl(p(17), p(18), p(19), p(20)),
  ];
}

export class PoseExtractor {
  private readonly rootYawFilter = new OneEuroFilter(1.5, 0.08);
  private readonly hipOffsetFilter = new Vec3OneEuroFilter(1.4, 0.08, 1.0, false);
  private readonly spineDirFilter = new Vec3OneEuroFilter(1.8, 0.12);
  private readonly shoulderTwistFilter = new OneEuroFilter(1.6, 0.09);
  private readonly shoulderTiltFilter = new OneEuroFilter(1.6, 0.09);
  private readonly headForwardFilter = new Vec3OneEuroFilter(2.0, 0.14);
  private readonly headUpFilter = new Vec3OneEuroFilter(2.0, 0.14);

  private readonly upperArmLFilter = new Vec3OneEuroFilter(2.2, 0.22);
  private readonly lowerArmLFilter = new Vec3OneEuroFilter(2.4, 0.26);
  private readonly handDirLFilter = new Vec3OneEuroFilter(2.4, 0.26);
  private readonly handEdgeLFilter = new Vec3OneEuroFilter(2.2, 0.22);

  private readonly upperArmRFilter = new Vec3OneEuroFilter(2.2, 0.22);
  private readonly lowerArmRFilter = new Vec3OneEuroFilter(2.4, 0.26);
  private readonly handDirRFilter = new Vec3OneEuroFilter(2.4, 0.26);
  private readonly handEdgeRFilter = new Vec3OneEuroFilter(2.2, 0.22);

  private readonly upperLegLFilter = new Vec3OneEuroFilter(1.8, 0.15);
  private readonly lowerLegLFilter = new Vec3OneEuroFilter(1.8, 0.15);
  private readonly footDirLFilter = new Vec3OneEuroFilter(1.6, 0.12);

  private readonly upperLegRFilter = new Vec3OneEuroFilter(1.8, 0.15);
  private readonly lowerLegRFilter = new Vec3OneEuroFilter(1.8, 0.15);
  private readonly footDirRFilter = new Vec3OneEuroFilter(1.6, 0.12);

  private readonly fingerFiltersL = Array.from({ length: 5 }, () => new OneEuroFilter(2.8, 0.2));
  private readonly fingerFiltersR = Array.from({ length: 5 }, () => new OneEuroFilter(2.8, 0.2));

  private baselineShoulderY: number | null = null;
  private baselineCenterX: number | null = null;

  reset() {
    this.rootYawFilter.reset(0);
    this.hipOffsetFilter.reset([0, 0, 0]);
    this.spineDirFilter.reset(NEUTRAL_POSE_FRAME.spineDir);
    this.shoulderTwistFilter.reset(0);
    this.shoulderTiltFilter.reset(0);
    this.headForwardFilter.reset(NEUTRAL_POSE_FRAME.headForward);
    this.headUpFilter.reset(NEUTRAL_POSE_FRAME.headUp);
    this.upperArmLFilter.reset(NEUTRAL_POSE_FRAME.upperArmL);
    this.lowerArmLFilter.reset(NEUTRAL_POSE_FRAME.lowerArmL);
    this.handDirLFilter.reset(NEUTRAL_POSE_FRAME.handDirL);
    this.handEdgeLFilter.reset(NEUTRAL_POSE_FRAME.handPalmL);
    this.upperArmRFilter.reset(NEUTRAL_POSE_FRAME.upperArmR);
    this.lowerArmRFilter.reset(NEUTRAL_POSE_FRAME.lowerArmR);
    this.handDirRFilter.reset(NEUTRAL_POSE_FRAME.handDirR);
    this.handEdgeRFilter.reset(NEUTRAL_POSE_FRAME.handPalmR);
    this.upperLegLFilter.reset(NEUTRAL_POSE_FRAME.upperLegL);
    this.lowerLegLFilter.reset(NEUTRAL_POSE_FRAME.lowerLegL);
    this.footDirLFilter.reset(NEUTRAL_POSE_FRAME.footDirL);
    this.upperLegRFilter.reset(NEUTRAL_POSE_FRAME.upperLegR);
    this.lowerLegRFilter.reset(NEUTRAL_POSE_FRAME.lowerLegR);
    this.footDirRFilter.reset(NEUTRAL_POSE_FRAME.footDirR);
    this.fingerFiltersL.forEach((f, i) => f.reset(NEUTRAL_POSE_FRAME.fingerCurlL[i]!));
    this.fingerFiltersR.forEach((f, i) => f.reset(NEUTRAL_POSE_FRAME.fingerCurlR[i]!));
    this.baselineShoulderY = null;
    this.baselineCenterX = null;
  }

  extract(
    poseResult: PoseLandmarkerResult | null,
    handResult: HandLandmarkerResult | null,
    timestampMs: number,
  ): LivePoseFrame {
    const norm = poseResult?.landmarks?.[0];
    const world = poseResult?.worldLandmarks?.[0];
    if (!norm || !world || world.length < 33 || norm.length < 33) {
      return { ...NEUTRAL_POSE_FRAME, ts: timestampMs, active: false };
    }

    const lShoulderVis = visOf(norm[POSE.LEFT_SHOULDER], world[POSE.LEFT_SHOULDER]);
    const rShoulderVis = visOf(norm[POSE.RIGHT_SHOULDER], world[POSE.RIGHT_SHOULDER]);
    const torsoConf = Math.min(lShoulderVis, rShoulderVis);
    if (torsoConf < 0.35) {
      return { ...NEUTRAL_POSE_FRAME, ts: timestampMs, active: false };
    }

    const pWorld = (i: number) => toChar(world[i]!);
    const lShoulder = pWorld(POSE.LEFT_SHOULDER);
    const rShoulder = pWorld(POSE.RIGHT_SHOULDER);
    const shoulderMid = lShoulder.clone().add(rShoulder).multiplyScalar(0.5);

    const hipsVisible =
      visOf(norm[POSE.LEFT_HIP], world[POSE.LEFT_HIP]) > 0.4 &&
      visOf(norm[POSE.RIGHT_HIP], world[POSE.RIGHT_HIP]) > 0.4 &&
      inFrame(norm[POSE.LEFT_HIP], 1.02) &&
      inFrame(norm[POSE.RIGHT_HIP], 1.02);

    const lHip = pWorld(POSE.LEFT_HIP);
    const rHip = pWorld(POSE.RIGHT_HIP);
    const hipMid = lHip.clone().add(rHip).multiplyScalar(0.5);

    // Shoulder & hip yaw/tilt
    const shoulderVec = lShoulder.clone().sub(rShoulder);
    const shoulderYaw = Math.atan2(-shoulderVec.z, Math.max(0.08, Math.hypot(shoulderVec.x, shoulderVec.z)) * Math.sign(shoulderVec.x || 1));
    const shoulderTilt = clamp(Math.atan2(shoulderVec.y, Math.hypot(shoulderVec.x, shoulderVec.z)), -0.45, 0.45);

    let rootYaw = shoulderYaw * 0.45;
    let shoulderTwist = shoulderYaw * 0.55;
    if (hipsVisible) {
      const hipVec = lHip.clone().sub(rHip);
      const hipYaw = Math.atan2(-hipVec.z, Math.max(0.05, Math.hypot(hipVec.x, hipVec.z)) * Math.sign(hipVec.x || 1));
      rootYaw = clamp(hipYaw * 0.7 + shoulderYaw * 0.3, -1.35, 1.35);
      shoulderTwist = clamp(shoulderYaw - rootYaw, -0.75, 0.75);
    } else {
      rootYaw = clamp(rootYaw, -1.1, 1.1);
      shoulderTwist = clamp(shoulderTwist, -0.75, 0.75);
    }

    const spineRaw = hipsVisible
      ? shoulderMid.clone().sub(hipMid)
      : new Vector3(shoulderMid.x * 0.5, Math.max(0.35, shoulderMid.y), shoulderMid.z * 0.5);
    const spineDir = safeUnit(spineRaw, NEUTRAL_POSE_FRAME.spineDir);

    // Stage sway and duck/jump estimation from 2D framing
    const shoulderMid2DX = (norm[POSE.LEFT_SHOULDER]!.x + norm[POSE.RIGHT_SHOULDER]!.x) * 0.5;
    const shoulderMid2DY = (norm[POSE.LEFT_SHOULDER]!.y + norm[POSE.RIGHT_SHOULDER]!.y) * 0.5;
    const shoulderSpan2D = Math.max(0.08, Math.hypot(
      norm[POSE.LEFT_SHOULDER]!.x - norm[POSE.RIGHT_SHOULDER]!.x,
      norm[POSE.LEFT_SHOULDER]!.y - norm[POSE.RIGHT_SHOULDER]!.y,
    ));

    if (this.baselineShoulderY === null) this.baselineShoulderY = shoulderMid2DY;
    if (this.baselineCenterX === null) this.baselineCenterX = shoulderMid2DX;

    const deltaShoulderNormY = (this.baselineShoulderY - shoulderMid2DY) / shoulderSpan2D;
    // Adapt baseline gently only when near neutral posture so sustained crouch/jump stays accurate.
    if (Math.abs(deltaShoulderNormY) < 0.32) {
      this.baselineShoulderY = this.baselineShoulderY * 0.992 + shoulderMid2DY * 0.008;
    }
    this.baselineCenterX = this.baselineCenterX * 0.995 + shoulderMid2DX * 0.005;

    const swayX = clamp((shoulderMid2DX - this.baselineCenterX) * 1.1, -0.32, 0.32);
    let verticalDeltaY = 0;
    if (deltaShoulderNormY < -0.22) {
      // User ducked/squatted lower in the frame
      verticalDeltaY = clamp((deltaShoulderNormY + 0.22) * 0.38, -0.38, 0);
    } else if (deltaShoulderNormY > 0.26) {
      // User jumped / rose significantly above baseline
      verticalDeltaY = clamp((deltaShoulderNormY - 0.26) * 0.35, 0, 0.24);
    }

    // Head 3D orientation from ears, eyes, nose, mouth
    const nose = pWorld(POSE.NOSE);
    const lEar = pWorld(POSE.LEFT_EAR);
    const rEar = pWorld(POSE.RIGHT_EAR);
    const lEye = pWorld(POSE.LEFT_EYE);
    const rEye = pWorld(POSE.RIGHT_EYE);
    const mouthMid = pWorld(POSE.MOUTH_LEFT).add(pWorld(POSE.MOUTH_RIGHT)).multiplyScalar(0.5);
    const eyeMid = lEye.clone().add(rEye).multiplyScalar(0.5);
    const earMid = lEar.clone().add(rEar).multiplyScalar(0.5);

    const earVis = Math.min(visOf(norm[POSE.LEFT_EAR], world[POSE.LEFT_EAR]), visOf(norm[POSE.RIGHT_EAR], world[POSE.RIGHT_EAR]));
    const headLeftVec = earVis > 0.45
      ? lEar.clone().sub(rEar).multiplyScalar(0.5).add(lEye.clone().sub(rEye).multiplyScalar(0.5))
      : lEye.clone().sub(rEye);
    const headUpRaw = eyeMid.clone().sub(mouthMid);
    if (headUpRaw.lengthSq() < 1e-5) headUpRaw.set(0, 1, 0);
    headUpRaw.normalize();

    let headForwardRaw = headLeftVec.clone().cross(headUpRaw);
    const noseFwd = nose.clone().sub(earMid);
    if (noseFwd.lengthSq() > 1e-5) {
      noseFwd.normalize();
      if (headForwardRaw.lengthSq() > 1e-5) {
        headForwardRaw.normalize().multiplyScalar(0.75).add(noseFwd.multiplyScalar(0.25));
      } else {
        headForwardRaw = noseFwd;
      }
    }
    const headForward = safeUnit(headForwardRaw, NEUTRAL_POSE_FRAME.headForward);
    const headUp = safeUnit(headUpRaw, NEUTRAL_POSE_FRAME.headUp);

    // Match optional HandLandmarker hands to Pose left/right wrists by 2D proximity
    let matchedHandL: Point3[] | null = null;
    let matchedHandR: Point3[] | null = null;
    if (handResult?.landmarks?.length && handResult.worldLandmarks?.length) {
      const wrist2DL = norm[POSE.LEFT_WRIST];
      const wrist2DR = norm[POSE.RIGHT_WRIST];
      let bestDistL = 0.2;
      let bestDistR = 0.2;
      for (let i = 0; i < handResult.landmarks.length; i++) {
        const h2d = handResult.landmarks[i]?.[0];
        const hWorld = handResult.worldLandmarks[i];
        if (!h2d || !hWorld || hWorld.length < 21) continue;
        const dL = wrist2DL ? Math.hypot(h2d.x - wrist2DL.x, h2d.y - wrist2DL.y) : Infinity;
        const dR = wrist2DR ? Math.hypot(h2d.x - wrist2DR.x, h2d.y - wrist2DR.y) : Infinity;
        if (dL < dR && dL < bestDistL) {
          bestDistL = dL;
          matchedHandL = hWorld;
        } else if (dR <= dL && dR < bestDistR) {
          bestDistR = dR;
          matchedHandR = hWorld;
        }
      }
    }

    // Left & Right Arms
    const lElbow = pWorld(POSE.LEFT_ELBOW);
    const lWrist = pWorld(POSE.LEFT_WRIST);
    const rElbow = pWorld(POSE.RIGHT_ELBOW);
    const rWrist = pWorld(POSE.RIGHT_WRIST);

    const armConfL = clamp(Math.min(lShoulderVis, visOf(norm[POSE.LEFT_ELBOW], world[POSE.LEFT_ELBOW]), visOf(norm[POSE.LEFT_WRIST], world[POSE.LEFT_WRIST])), 0, 1);
    const armConfR = clamp(Math.min(rShoulderVis, visOf(norm[POSE.RIGHT_ELBOW], world[POSE.RIGHT_ELBOW]), visOf(norm[POSE.RIGHT_WRIST], world[POSE.RIGHT_WRIST])), 0, 1);

    const upperArmLRaw = safeUnit(lElbow.clone().sub(lShoulder), NEUTRAL_POSE_FRAME.upperArmL);
    const lowerArmLRaw = safeUnit(lWrist.clone().sub(lElbow), NEUTRAL_POSE_FRAME.lowerArmL);
    const upperArmRRaw = safeUnit(rElbow.clone().sub(rShoulder), NEUTRAL_POSE_FRAME.upperArmR);
    const lowerArmRRaw = safeUnit(rWrist.clone().sub(rElbow), NEUTRAL_POSE_FRAME.lowerArmR);

    let handDirLRaw: Vec3Tuple;
    let handEdgeLRaw: Vec3Tuple;
    let fingerCurlLRaw: FingerCurls = [0.22, 0.22, 0.22, 0.22, 0.22];
    if (matchedHandL) {
      const hw = (i: number) => toChar(matchedHandL![i]!);
      handDirLRaw = safeUnit(hw(9).sub(hw(0)), lowerArmLRaw);
      handEdgeLRaw = safeUnit(hw(5).sub(hw(17)), NEUTRAL_POSE_FRAME.handPalmL);
      fingerCurlLRaw = extractFingerCurls(matchedHandL);
    } else {
      const lIndex = pWorld(POSE.LEFT_INDEX);
      const lPinky = pWorld(POSE.LEFT_PINKY);
      handDirLRaw = safeUnit(lIndex.clone().add(lPinky).multiplyScalar(0.5).sub(lWrist), lowerArmLRaw);
      handEdgeLRaw = safeUnit(lIndex.clone().sub(lPinky), NEUTRAL_POSE_FRAME.handPalmL);
    }

    let handDirRRaw: Vec3Tuple;
    let handEdgeRRaw: Vec3Tuple;
    let fingerCurlRRaw: FingerCurls = [0.22, 0.22, 0.22, 0.22, 0.22];
    if (matchedHandR) {
      const hw = (i: number) => toChar(matchedHandR![i]!);
      handDirRRaw = safeUnit(hw(9).sub(hw(0)), lowerArmRRaw);
      handEdgeRRaw = safeUnit(hw(5).sub(hw(17)), NEUTRAL_POSE_FRAME.handPalmR);
      fingerCurlRRaw = extractFingerCurls(matchedHandR);
    } else {
      const rIndex = pWorld(POSE.RIGHT_INDEX);
      const rPinky = pWorld(POSE.RIGHT_PINKY);
      handDirRRaw = safeUnit(rIndex.clone().add(rPinky).multiplyScalar(0.5).sub(rWrist), lowerArmRRaw);
      handEdgeRRaw = safeUnit(rIndex.clone().sub(rPinky), NEUTRAL_POSE_FRAME.handPalmR);
    }

    // Left & Right Legs (only trust when knees & ankles are inside frame & confident)
    const legVisL = Math.min(
      visOf(norm[POSE.LEFT_HIP], world[POSE.LEFT_HIP]),
      visOf(norm[POSE.LEFT_KNEE], world[POSE.LEFT_KNEE]),
      visOf(norm[POSE.LEFT_ANKLE], world[POSE.LEFT_ANKLE]),
    );
    const legInFrameL = inFrame(norm[POSE.LEFT_KNEE], 0.97) && inFrame(norm[POSE.LEFT_ANKLE], 0.98);
    const legConfL = legInFrameL && legVisL > 0.5 ? clamp(legVisL, 0, 1) : 0;

    const legVisR = Math.min(
      visOf(norm[POSE.RIGHT_HIP], world[POSE.RIGHT_HIP]),
      visOf(norm[POSE.RIGHT_KNEE], world[POSE.RIGHT_KNEE]),
      visOf(norm[POSE.RIGHT_ANKLE], world[POSE.RIGHT_ANKLE]),
    );
    const legInFrameR = inFrame(norm[POSE.RIGHT_KNEE], 0.97) && inFrame(norm[POSE.RIGHT_ANKLE], 0.98);
    const legConfR = legInFrameR && legVisR > 0.5 ? clamp(legVisR, 0, 1) : 0;

    const lKnee = pWorld(POSE.LEFT_KNEE);
    const lAnkle = pWorld(POSE.LEFT_ANKLE);
    const rKnee = pWorld(POSE.RIGHT_KNEE);
    const rAnkle = pWorld(POSE.RIGHT_ANKLE);

    const upperLegLRaw = legConfL > 0 ? safeUnit(lKnee.clone().sub(lHip), NEUTRAL_POSE_FRAME.upperLegL) : NEUTRAL_POSE_FRAME.upperLegL;
    const lowerLegLRaw = legConfL > 0 ? safeUnit(lAnkle.clone().sub(lKnee), NEUTRAL_POSE_FRAME.lowerLegL) : NEUTRAL_POSE_FRAME.lowerLegL;
    const footDirLRaw = legConfL > 0
      ? safeUnit(pWorld(POSE.LEFT_FOOT_INDEX).sub(pWorld(POSE.LEFT_HEEL)), NEUTRAL_POSE_FRAME.footDirL)
      : NEUTRAL_POSE_FRAME.footDirL;

    const upperLegRRaw = legConfR > 0 ? safeUnit(rKnee.clone().sub(rHip), NEUTRAL_POSE_FRAME.upperLegR) : NEUTRAL_POSE_FRAME.upperLegR;
    const lowerLegRRaw = legConfR > 0 ? safeUnit(rAnkle.clone().sub(rKnee), NEUTRAL_POSE_FRAME.lowerLegR) : NEUTRAL_POSE_FRAME.lowerLegR;
    const footDirRRaw = legConfR > 0
      ? safeUnit(pWorld(POSE.RIGHT_FOOT_INDEX).sub(pWorld(POSE.RIGHT_HEEL)), NEUTRAL_POSE_FRAME.footDirR)
      : NEUTRAL_POSE_FRAME.footDirR;

    const fingerCurlL: FingerCurls = [
      this.fingerFiltersL[0]!.filter(fingerCurlLRaw[0], timestampMs),
      this.fingerFiltersL[1]!.filter(fingerCurlLRaw[1], timestampMs),
      this.fingerFiltersL[2]!.filter(fingerCurlLRaw[2], timestampMs),
      this.fingerFiltersL[3]!.filter(fingerCurlLRaw[3], timestampMs),
      this.fingerFiltersL[4]!.filter(fingerCurlLRaw[4], timestampMs),
    ];
    const fingerCurlR: FingerCurls = [
      this.fingerFiltersR[0]!.filter(fingerCurlRRaw[0], timestampMs),
      this.fingerFiltersR[1]!.filter(fingerCurlRRaw[1], timestampMs),
      this.fingerFiltersR[2]!.filter(fingerCurlRRaw[2], timestampMs),
      this.fingerFiltersR[3]!.filter(fingerCurlRRaw[3], timestampMs),
      this.fingerFiltersR[4]!.filter(fingerCurlRRaw[4], timestampMs),
    ];

    return {
      ts: timestampMs,
      active: true,
      confidence: clamp(torsoConf, 0, 1),
      rootYaw: this.rootYawFilter.filter(rootYaw, timestampMs),
      hipOffset: this.hipOffsetFilter.filter([swayX, verticalDeltaY, 0], timestampMs),
      spineDir: this.spineDirFilter.filter(spineDir, timestampMs),
      shoulderTwist: this.shoulderTwistFilter.filter(shoulderTwist, timestampMs),
      shoulderTilt: this.shoulderTiltFilter.filter(shoulderTilt, timestampMs),
      headForward: this.headForwardFilter.filter(headForward, timestampMs),
      headUp: this.headUpFilter.filter(headUp, timestampMs),
      upperArmL: this.upperArmLFilter.filter(upperArmLRaw, timestampMs),
      lowerArmL: this.lowerArmLFilter.filter(lowerArmLRaw, timestampMs),
      handDirL: this.handDirLFilter.filter(handDirLRaw, timestampMs),
      handPalmL: this.handEdgeLFilter.filter(handEdgeLRaw, timestampMs),
      armConfL,
      fingerCurlL,
      upperArmR: this.upperArmRFilter.filter(upperArmRRaw, timestampMs),
      lowerArmR: this.lowerArmRFilter.filter(lowerArmRRaw, timestampMs),
      handDirR: this.handDirRFilter.filter(handDirRRaw, timestampMs),
      handPalmR: this.handEdgeRFilter.filter(handEdgeRRaw, timestampMs),
      armConfR,
      fingerCurlR,
      upperLegL: this.upperLegLFilter.filter(upperLegLRaw, timestampMs),
      lowerLegL: this.lowerLegLFilter.filter(lowerLegLRaw, timestampMs),
      footDirL: this.footDirLFilter.filter(footDirLRaw, timestampMs),
      legConfL,
      upperLegR: this.upperLegRFilter.filter(upperLegRRaw, timestampMs),
      lowerLegR: this.lowerLegRFilter.filter(lowerLegRRaw, timestampMs),
      footDirR: this.footDirRFilter.filter(footDirRRaw, timestampMs),
      legConfR,
    };
  }
}
