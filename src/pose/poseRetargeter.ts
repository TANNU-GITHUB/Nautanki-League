import { AnimationMixer, MathUtils, Matrix4, Quaternion, Vector3, type AnimationClip, type Object3D } from 'three';
import { NEUTRAL_POSE_FRAME, type LivePoseFrame, type Vec3Tuple } from '../types/pose';

type FingerBoneChain = {
  bones: Object3D[];
  localCurlAxis: Vector3;
};

type BoneFrameRef = {
  bone: Object3D;
  child: Object3D;
  localBasisInv: Quaternion;
};

type ArmRig = {
  side: 1 | -1;
  shoulder: Object3D;
  upper: BoneFrameRef;
  lower: BoneFrameRef;
  wrist: BoneFrameRef;
  fingers: FingerBoneChain[];
};

type LegRig = {
  side: 1 | -1;
  upper: BoneFrameRef;
  lower: BoneFrameRef;
  end: Object3D;
  foot: Object3D;
  footEnd: Object3D;
  footBasisInv: Quaternion;
  footOffset: Vector3;
};

export type CharacterPoseRig = {
  model: Object3D;
  modelScale: number;
  hipHeight: number;
  footRestWorldY: number;
  body: Object3D;
  hips: Object3D;
  abdomen: BoneFrameRef;
  torso: BoneFrameRef;
  chest: BoneFrameRef;
  neck: BoneFrameRef;
  head: BoneFrameRef;
  arms: [ArmRig, ArmRig];
  legs: [LegRig, LegRig];
  mixer: AnimationMixer;
  saved: Array<{ o: Object3D; p: Vector3; q: Quaternion }>;
};

const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _m1 = new Matrix4();
const _q1 = new Quaternion();
const _q2 = new Quaternion();
const _q3 = new Quaternion();
const _q4 = new Quaternion();

const WORLD_UP = new Vector3(0, 1, 0);
const WORLD_FWD = new Vector3(0, 0, 1);

function at(o: Object3D, out = new Vector3()): Vector3 {
  return o.getWorldPosition(out);
}

function makeBasisQuat(primary: Vector3, secondary: Vector3, out: Quaternion): boolean {
  const e1 = _v1.copy(primary);
  if (e1.lengthSq() < 1e-8) return false;
  e1.normalize();

  const e3 = _v2.copy(e1).cross(secondary);
  if (e3.lengthSq() < 1e-8) return false;
  e3.normalize();

  const e2 = _v3.copy(e3).cross(e1).normalize();
  _m1.makeBasis(e1, e2, e3);
  out.setFromRotationMatrix(_m1);
  return true;
}

function createBoneFrameRef(bone: Object3D, child: Object3D, restPrimaryChar: Vector3, restSecondaryChar: Vector3): BoneFrameRef {
  const qIdle = bone.getWorldQuaternion(new Quaternion());
  const invIdle = qIdle.clone().invert();
  const localPrimary = restPrimaryChar.clone().normalize().applyQuaternion(invIdle);
  const localSecondary = restSecondaryChar.clone().normalize().applyQuaternion(invIdle);
  const qLocal = new Quaternion();
  if (!makeBasisQuat(localPrimary, localSecondary, qLocal)) {
    qLocal.copy(invIdle);
  }
  return {
    bone,
    child,
    localBasisInv: qLocal.invert(),
  };
}

/** Rotates a bone so the line to its child blends towards a direction given in character space. */
export function aimBone(root: Object3D, bone: Object3D, child: Object3D, target: Vec3Tuple, weight: number) {
  if (weight <= 0.001) return;
  bone.updateWorldMatrix(true, true);
  const current = at(child, _v1).sub(at(bone, _v2));
  if (current.lengthSq() < 1e-8) return;
  current.normalize();

  const wanted = _v3.set(target[0], target[1], target[2]);
  if (wanted.lengthSq() < 1e-8) return;
  wanted.normalize().applyQuaternion(root.getWorldQuaternion(_q1));

  const next = current.clone().lerp(wanted, weight);
  if (next.lengthSq() < 1e-8) return;
  next.normalize();

  const world = _q2.setFromUnitVectors(current, next).multiply(bone.getWorldQuaternion(_q3));
  const parentInv = bone.parent!.getWorldQuaternion(_q4).invert();
  bone.quaternion.copy(parentInv.multiply(world));
  bone.updateWorldMatrix(false, true);
}

/** Aligns a bone using two orthogonal character-space axes (direction + twist/roll). */
function alignBoneFrame(
  root: Object3D,
  ref: BoneFrameRef,
  targetPrimaryChar: Vector3,
  targetSecondaryChar: Vector3,
  weight: number,
) {
  if (weight <= 0.001) return;
  const rootQuat = root.getWorldQuaternion(_q1);
  const worldPrimary = targetPrimaryChar.clone().applyQuaternion(rootQuat);
  const worldSecondary = targetSecondaryChar.clone().applyQuaternion(rootQuat);

  const qTargetBasis = _q2;
  if (!makeBasisQuat(worldPrimary, worldSecondary, qTargetBasis)) {
    aimBone(root, ref.bone, ref.child, [targetPrimaryChar.x, targetPrimaryChar.y, targetPrimaryChar.z], weight);
    return;
  }

  const qDesiredWorld = qTargetBasis.multiply(ref.localBasisInv);
  const qParentInv = ref.bone.parent!.getWorldQuaternion(_q3).invert();
  const qDesiredLocal = qParentInv.multiply(qDesiredWorld);
  ref.bone.quaternion.slerp(qDesiredLocal, MathUtils.clamp(weight, 0, 1));
  ref.bone.updateWorldMatrix(false, true);
}

export function buildCharacterPoseRig(model: Object3D, animations: AnimationClip[]): CharacterPoseRig {
  const mixer = new AnimationMixer(model);
  const idle = animations.find((c) => /idle_neutral/i.test(c.name)) ?? animations.find((c) => /idle$/i.test(c.name));
  if (idle) {
    mixer.clipAction(idle).play();
    mixer.update(0.05);
  }
  model.updateMatrixWorld(true);

  const bone = (name: string) => model.getObjectByName(name)!;
  const pos = (name: string) => at(bone(name));

  const body = bone('Body');
  const hips = bone('Hips');
  const abdomenBone = bone('Abdomen');
  const torsoBone = bone('Torso');
  const chestBone = bone('Chest');
  const neckBone = bone('Neck');
  const headBone = bone('Head');
  const headEndBone = bone('Head_end');

  const shoulderL = bone('ShoulderL');
  const shoulderR = bone('ShoulderR');
  const charLeftRest = pos('ShoulderL').sub(pos('ShoulderR')).normalize();

  const abdomen = createBoneFrameRef(abdomenBone, torsoBone, pos('Torso').sub(pos('Abdomen')), charLeftRest);
  const torso = createBoneFrameRef(torsoBone, chestBone, pos('Chest').sub(pos('Torso')), charLeftRest);
  const chest = createBoneFrameRef(chestBone, neckBone, pos('Neck').sub(pos('Chest')), charLeftRest);
  const neck = createBoneFrameRef(neckBone, headBone, pos('Head').sub(pos('Neck')), WORLD_FWD);
  const head = createBoneFrameRef(headBone, headEndBone, pos('Head_end').sub(pos('Head')), WORLD_FWD);

  const arms = (['L', 'R'] as const).map((sideChar): ArmRig => {
    const side = sideChar === 'L' ? 1 : -1;
    const shoulder = bone(`Shoulder${sideChar}`);
    const upperBone = bone(`UpperArm${sideChar}`);
    const lowerBone = bone(`LowerArm${sideChar}`);
    const wristBone = bone(`Wrist${sideChar}`);
    const middle2 = bone(`Middle2${sideChar}`);
    const index2 = bone(`Index2${sideChar}`);
    const pinky2 = bone(`Pinky2${sideChar}`);

    const upperRest = pos(`LowerArm${sideChar}`).sub(pos(`UpperArm${sideChar}`)).normalize();
    const lowerRest = pos(`Wrist${sideChar}`).sub(pos(`LowerArm${sideChar}`)).normalize();
    const elbowNormalRest = upperRest.clone().cross(lowerRest);
    if (elbowNormalRest.lengthSq() < 1e-4) elbowNormalRest.set(-1, 0, 0);

    const handDirRest = at(middle2).sub(at(wristBone)).normalize();
    const handEdgeRest = at(index2).sub(at(pinky2)).normalize();
    // In Idle_Neutral, Left palm faces -X (inward) and Right palm faces +X (inward).
    const palmNormalRest = new Vector3(-side, 0, 0);

    const makeFingerChain = (names: string[]): FingerBoneChain => {
      const chainBones = names.map((n) => bone(n)).filter(Boolean);
      const first = chainBones[0]!;
      const second = chainBones[1] ?? first;
      const segDir = at(second).sub(at(first));
      if (segDir.lengthSq() < 1e-6) segDir.set(0, -1, 0);
      segDir.normalize();
      const curlCharAxis = segDir.clone().cross(palmNormalRest).normalize();
      const localCurlAxis = curlCharAxis.applyQuaternion(first.getWorldQuaternion(new Quaternion()).invert()).normalize();
      return { bones: chainBones.slice(0, -1), localCurlAxis };
    };

    const fingers: FingerBoneChain[] = [
      makeFingerChain([`Thumb2${sideChar}`, `Thumb3${sideChar}`, `Thumb3${sideChar}_end`]),
      makeFingerChain([`Index2${sideChar}`, `Index3${sideChar}`, `Index4${sideChar}`, `Index4${sideChar}_end`]),
      makeFingerChain([`Middle2${sideChar}`, `Middle3${sideChar}`, `Middle4${sideChar}`, `Middle4${sideChar}_end`]),
      makeFingerChain([`Ring2${sideChar}`, `Ring3${sideChar}`, `Ring4${sideChar}`, `Ring4${sideChar}_end`]),
      makeFingerChain([`Pinky2${sideChar}`, `Pinky3${sideChar}`, `Pinky4${sideChar}`, `Pinky4${sideChar}_end`]),
    ];

    return {
      side,
      shoulder,
      upper: createBoneFrameRef(upperBone, lowerBone, upperRest, elbowNormalRest),
      lower: createBoneFrameRef(lowerBone, wristBone, lowerRest, handEdgeRest),
      wrist: createBoneFrameRef(wristBone, middle2, handDirRest, handEdgeRest),
      fingers,
    };
  }) as [ArmRig, ArmRig];

  const legs = (['L', 'R'] as const).map((sideChar): LegRig => {
    const side = sideChar === 'L' ? 1 : -1;
    const upperBone = bone(`UpperLeg${sideChar}`);
    const lowerBone = bone(`LowerLeg${sideChar}`);
    const endBone = bone(`LowerLeg${sideChar}_end`);
    const footBone = bone(`Foot${sideChar}`);
    const footEndBone = bone(`Foot${sideChar}_end`);

    const upperRest = at(lowerBone).sub(at(upperBone)).normalize();
    const lowerRest = at(endBone).sub(at(lowerBone)).normalize();
    const footRest = at(footEndBone).sub(at(footBone)).normalize();

    const qFootIdle = footBone.getWorldQuaternion(new Quaternion());
    const footLocalPrimary = footRest.clone().applyQuaternion(qFootIdle.clone().invert());
    const footLocalUp = WORLD_UP.clone().applyQuaternion(qFootIdle.clone().invert());
    const qFootLocal = new Quaternion();
    makeBasisQuat(footLocalPrimary, footLocalUp, qFootLocal);

    return {
      side,
      upper: createBoneFrameRef(upperBone, lowerBone, upperRest, WORLD_FWD),
      lower: createBoneFrameRef(lowerBone, endBone, lowerRest, WORLD_FWD),
      end: endBone,
      foot: footBone,
      footEnd: footEndBone,
      footBasisInv: qFootLocal.invert(),
      footOffset: lowerBone.worldToLocal(at(footBone)),
    };
  }) as [LegRig, LegRig];

  const hipHeight = at(legs[0].upper.bone).y;
  const footRestWorldY = Math.min(at(legs[0].foot).y, at(legs[1].foot).y);
  const modelScale = body.parent?.getWorldScale(new Vector3()).y || 1;

  const fingerBones = arms.flatMap((a) => a.fingers.flatMap((f) => f.bones));
  const posed = [
    body,
    hips,
    abdomenBone,
    torsoBone,
    chestBone,
    neckBone,
    headBone,
    shoulderL,
    shoulderR,
    ...arms.flatMap((a) => [a.upper.bone, a.lower.bone, a.wrist.bone]),
    ...legs.flatMap((l) => [l.upper.bone, l.lower.bone, l.foot]),
    ...fingerBones,
  ];
  const saved = posed.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone() }));

  return {
    model,
    modelScale,
    hipHeight,
    footRestWorldY,
    body,
    hips,
    abdomen,
    torso,
    chest,
    neck,
    head,
    arms,
    legs,
    mixer,
    saved,
  };
}

function lerpTuple(a: Vec3Tuple, b: Vec3Tuple, t: number, normalize = true): Vec3Tuple {
  const x = MathUtils.lerp(a[0], b[0], t);
  const y = MathUtils.lerp(a[1], b[1], t);
  const z = MathUtils.lerp(a[2], b[2], t);
  if (!normalize) return [x, y, z];
  const len = Math.hypot(x, y, z);
  return len > 1e-5 ? [x / len, y / len, z / len] : b;
}

export function dampPoseFrame(target: LivePoseFrame, incoming: LivePoseFrame, lambda: number, delta: number) {
  const alpha = 1 - Math.exp(-lambda * Math.min(delta, 0.1));
  target.ts = incoming.ts;
  target.active = incoming.active;
  target.confidence = MathUtils.lerp(target.confidence, incoming.confidence, alpha);
  target.rootYaw = MathUtils.lerp(target.rootYaw, incoming.rootYaw, alpha);
  target.hipOffset = lerpTuple(target.hipOffset, incoming.hipOffset, alpha, false);
  target.spineDir = lerpTuple(target.spineDir, incoming.spineDir, alpha);
  target.shoulderTwist = MathUtils.lerp(target.shoulderTwist, incoming.shoulderTwist, alpha);
  target.shoulderTilt = MathUtils.lerp(target.shoulderTilt, incoming.shoulderTilt, alpha);
  target.headForward = lerpTuple(target.headForward, incoming.headForward, alpha);
  target.headUp = lerpTuple(target.headUp, incoming.headUp, alpha);

  target.upperArmL = lerpTuple(target.upperArmL, incoming.upperArmL, alpha);
  target.lowerArmL = lerpTuple(target.lowerArmL, incoming.lowerArmL, alpha);
  target.handDirL = lerpTuple(target.handDirL, incoming.handDirL, alpha);
  target.handPalmL = lerpTuple(target.handPalmL, incoming.handPalmL, alpha);
  target.armConfL = MathUtils.lerp(target.armConfL, incoming.armConfL, alpha);

  target.upperArmR = lerpTuple(target.upperArmR, incoming.upperArmR, alpha);
  target.lowerArmR = lerpTuple(target.lowerArmR, incoming.lowerArmR, alpha);
  target.handDirR = lerpTuple(target.handDirR, incoming.handDirR, alpha);
  target.handPalmR = lerpTuple(target.handPalmR, incoming.handPalmR, alpha);
  target.armConfR = MathUtils.lerp(target.armConfR, incoming.armConfR, alpha);

  for (let i = 0; i < 5; i++) {
    target.fingerCurlL[i] = MathUtils.lerp(target.fingerCurlL[i]!, incoming.fingerCurlL[i]!, alpha);
    target.fingerCurlR[i] = MathUtils.lerp(target.fingerCurlR[i]!, incoming.fingerCurlR[i]!, alpha);
  }

  target.upperLegL = lerpTuple(target.upperLegL, incoming.upperLegL, alpha);
  target.lowerLegL = lerpTuple(target.lowerLegL, incoming.lowerLegL, alpha);
  target.footDirL = lerpTuple(target.footDirL, incoming.footDirL, alpha);
  target.legConfL = MathUtils.lerp(target.legConfL, incoming.legConfL, alpha);

  target.upperLegR = lerpTuple(target.upperLegR, incoming.upperLegR, alpha);
  target.lowerLegR = lerpTuple(target.lowerLegR, incoming.lowerLegR, alpha);
  target.footDirR = lerpTuple(target.footDirR, incoming.footDirR, alpha);
  target.legConfR = MathUtils.lerp(target.legConfR, incoming.legConfR, alpha);
}

export function cloneNeutralPoseFrame(): LivePoseFrame {
  return {
    ...NEUTRAL_POSE_FRAME,
    hipOffset: [...NEUTRAL_POSE_FRAME.hipOffset],
    spineDir: [...NEUTRAL_POSE_FRAME.spineDir],
    headForward: [...NEUTRAL_POSE_FRAME.headForward],
    headUp: [...NEUTRAL_POSE_FRAME.headUp],
    upperArmL: [...NEUTRAL_POSE_FRAME.upperArmL],
    lowerArmL: [...NEUTRAL_POSE_FRAME.lowerArmL],
    handDirL: [...NEUTRAL_POSE_FRAME.handDirL],
    handPalmL: [...NEUTRAL_POSE_FRAME.handPalmL],
    fingerCurlL: [...NEUTRAL_POSE_FRAME.fingerCurlL],
    upperArmR: [...NEUTRAL_POSE_FRAME.upperArmR],
    lowerArmR: [...NEUTRAL_POSE_FRAME.lowerArmR],
    handDirR: [...NEUTRAL_POSE_FRAME.handDirR],
    handPalmR: [...NEUTRAL_POSE_FRAME.handPalmR],
    fingerCurlR: [...NEUTRAL_POSE_FRAME.fingerCurlR],
    upperLegL: [...NEUTRAL_POSE_FRAME.upperLegL],
    lowerLegL: [...NEUTRAL_POSE_FRAME.lowerLegL],
    footDirL: [...NEUTRAL_POSE_FRAME.footDirL],
    upperLegR: [...NEUTRAL_POSE_FRAME.upperLegR],
    lowerLegR: [...NEUTRAL_POSE_FRAME.lowerLegR],
    footDirR: [...NEUTRAL_POSE_FRAME.footDirR],
  };
}

/**
 * Applies a live MediaPipe-derived pose frame onto the character rig.
 * `weight` blends smoothly from Idle_Neutral (0) to full pose mirroring (1).
 */
export function applyPoseToRig(root: Object3D, rig: CharacterPoseRig, frame: LivePoseFrame, weight: number) {
  if (weight <= 0.001) return;
  const w = MathUtils.clamp(weight, 0, 1);

  // 1. Body translation (stage sway + crouch/jump) and root yaw
  const scaleInv = 1 / (rig.modelScale || 1);
  rig.body.position.x += frame.hipOffset[0] * w * scaleInv;
  rig.body.position.y += frame.hipOffset[1] * w * scaleInv;
  rig.body.position.z += frame.hipOffset[2] * w * scaleInv;
  const yawQuat = new Quaternion().setFromAxisAngle(WORLD_UP, frame.rootYaw * w);
  rig.body.quaternion.premultiply(yawQuat);
  rig.body.updateWorldMatrix(false, true);

  // 2. Spine chain: Abdomen -> Torso -> Chest
  const spineDir = new Vector3(...frame.spineDir).normalize();
  // Clamp extreme spine lean so characters stay balanced and readable
  if (spineDir.y < 0.35) {
    spineDir.y = 0.35;
    spineDir.normalize();
  }
  const totalYaw = frame.rootYaw + frame.shoulderTwist;
  const spineLeft = new Vector3(Math.cos(totalYaw), Math.sin(frame.shoulderTilt), -Math.sin(totalYaw)).normalize();
  alignBoneFrame(root, rig.abdomen, spineDir, spineLeft, w * 0.38);
  alignBoneFrame(root, rig.torso, spineDir, spineLeft, w * 0.65);
  alignBoneFrame(root, rig.chest, spineDir, spineLeft, w * 0.95);

  // 3. Neck & Head (yaw, pitch, roll)
  const headUp = new Vector3(...frame.headUp).normalize();
  const headFwd = new Vector3(...frame.headForward).normalize();
  alignBoneFrame(root, rig.neck, headUp, headFwd, w * 0.38);
  alignBoneFrame(root, rig.head, headUp, headFwd, w * 0.95);

  // 4. Arms & Hands (Left & Right)
  const armConfigs = [
    {
      arm: rig.arms[0],
      upper: frame.upperArmL,
      lower: frame.lowerArmL,
      handDir: frame.handDirL,
      handPalm: frame.handPalmL,
      conf: frame.armConfL,
      curls: frame.fingerCurlL,
    },
    {
      arm: rig.arms[1],
      upper: frame.upperArmR,
      lower: frame.lowerArmR,
      handDir: frame.handDirR,
      handPalm: frame.handPalmR,
      conf: frame.armConfR,
      curls: frame.fingerCurlR,
    },
  ] as const;

  for (const cfg of armConfigs) {
    const aw = w * MathUtils.clamp(cfg.conf * 1.15, 0, 1);
    if (aw <= 0.005) continue;

    // Subtle clavicle shrug/elevation when arm lifts above horizontal
    const armLift = MathUtils.clamp((cfg.upper[1] + 0.15) * 0.38, -0.08, 0.25);
    const shrugTilt = cfg.arm.side * frame.shoulderTilt * 0.3;
    const shoulderTarget: Vec3Tuple = [cfg.arm.side * 0.92, MathUtils.clamp(0.32 + armLift + shrugTilt, -0.1, 0.72), 0];
    aimBone(root, cfg.arm.shoulder, cfg.arm.upper.bone, shoulderTarget, aw * 0.55);

    const upperVec = new Vector3(...cfg.upper).normalize();
    const lowerVec = new Vector3(...cfg.lower).normalize();
    const elbowCross = upperVec.clone().cross(lowerVec);
    const bendStrength = MathUtils.smoothstep(elbowCross.length(), 0.16, 0.45);
    if (bendStrength > 0.05) {
      alignBoneFrame(root, cfg.arm.upper, upperVec, elbowCross.normalize(), aw * bendStrength);
      if (bendStrength < 0.99) {
        aimBone(root, cfg.arm.upper.bone, cfg.arm.lower.bone, cfg.upper, aw * (1 - bendStrength));
      }
    } else {
      aimBone(root, cfg.arm.upper.bone, cfg.arm.lower.bone, cfg.upper, aw);
    }

    // Forearm follows elbow->wrist direction with partial pronation/supination toward palm edge
    const handDirVec = new Vector3(...cfg.handDir).normalize();
    const handEdgeVec = new Vector3(...cfg.handPalm).normalize();
    alignBoneFrame(root, cfg.arm.lower, lowerVec, handEdgeVec, aw * 0.45);
    aimBone(root, cfg.arm.lower.bone, cfg.arm.wrist.bone, cfg.lower, aw);

    // Wrist aligns full 3D palm orientation
    alignBoneFrame(root, cfg.arm.wrist, handDirVec, handEdgeVec, aw * 0.92);

    // Finger curls
    cfg.arm.fingers.forEach((chain, fingerIdx) => {
      const curl = cfg.curls[fingerIdx] ?? 0.2;
      const deltaCurl = (curl - 0.18) * aw;
      const maxRad = fingerIdx === 0 ? 0.65 : 1.05;
      const angle = MathUtils.clamp(deltaCurl * maxRad, -0.22, maxRad);
      chain.bones.forEach((fingerBone, segIdx) => {
        const segAngle = angle * (segIdx === 0 ? 0.9 : 0.75);
        _q1.setFromAxisAngle(chain.localCurlAxis, segAngle);
        fingerBone.quaternion.multiply(_q1);
      });
    });
  }

  // 5. Legs & Grounding
  const facingFwd = new Vector3(Math.sin(frame.rootYaw), 0, Math.cos(frame.rootYaw));
  const crouchAmount = Math.max(0, -frame.hipOffset[1]);

  const legConfigs = [
    {
      leg: rig.legs[0],
      upper: frame.upperLegL,
      lower: frame.lowerLegL,
      footDir: frame.footDirL,
      conf: frame.legConfL,
    },
    {
      leg: rig.legs[1],
      upper: frame.upperLegR,
      lower: frame.lowerLegR,
      footDir: frame.footDirR,
      conf: frame.legConfR,
    },
  ] as const;

  for (const lcfg of legConfigs) {
    const lw = w * lcfg.conf;
    if (lw > 0.05) {
      const upperLegVec = new Vector3(...lcfg.upper).normalize();
      const lowerLegVec = new Vector3(...lcfg.lower).normalize();
      alignBoneFrame(root, lcfg.leg.upper, upperLegVec, facingFwd, lw * 0.92);
      alignBoneFrame(root, lcfg.leg.lower, lowerLegVec, facingFwd, lw * 0.92);

      // Keep foot level on ground when near horizontal, or follow lifted foot tilt
      const footVec = new Vector3(...lcfg.footDir);
      footVec.y = MathUtils.clamp(footVec.y, -0.45, 0.45);
      if (footVec.lengthSq() < 1e-4) footVec.copy(facingFwd);
      footVec.normalize();

      const rootQuat = root.getWorldQuaternion(_q1);
      const worldFootDir = footVec.applyQuaternion(rootQuat);
      const qFootTarget = new Quaternion();
      if (makeBasisQuat(worldFootDir, WORLD_UP, qFootTarget)) {
        const qDesiredWorld = qFootTarget.multiply(lcfg.leg.footBasisInv);
        const qParentInv = lcfg.leg.foot.parent!.getWorldQuaternion(_q3).invert();
        lcfg.leg.foot.quaternion.slerp(qParentInv.multiply(qDesiredWorld), lw * 0.8);
      }
    } else if (crouchAmount > 0.03) {
      // Upper-body-only camera crouch: bend knees naturally instead of sinking straight through floor
      const bend = MathUtils.clamp(crouchAmount * 2.2, 0, 0.85);
      aimBone(root, lcfg.leg.upper.bone, lcfg.leg.lower.bone, [lcfg.leg.side * 0.08, -1, bend], w * 0.8);
      aimBone(root, lcfg.leg.lower.bone, lcfg.leg.end, [0, -1, -bend * 0.65], w * 0.8);
    }

    lcfg.leg.foot.position.copy(
      lcfg.leg.foot.parent!.worldToLocal(lcfg.leg.lower.bone.localToWorld(lcfg.leg.footOffset.clone())),
    );
  }

  // Keep the lowest foot grounded on the stage floor unless the performer jumped up
  rig.model.updateMatrixWorld(true);
  const minFootY = Math.min(at(rig.legs[0].foot, _v1).y, at(rig.legs[1].foot, _v2).y);
  const jumpAllowance = Math.max(0, frame.hipOffset[1]) * w;
  const targetFloorY = rig.footRestWorldY + jumpAllowance;
  if (minFootY < rig.footRestWorldY - 0.005 || jumpAllowance <= 0.025) {
    const corrWorldY = targetFloorY - minFootY;
    rig.body.position.y += corrWorldY * scaleInv;
    rig.body.updateWorldMatrix(true, true);
    for (const leg of rig.legs) {
      leg.foot.position.copy(
        leg.foot.parent!.worldToLocal(leg.lower.bone.localToWorld(leg.footOffset.clone())),
      );
    }
  }
}
