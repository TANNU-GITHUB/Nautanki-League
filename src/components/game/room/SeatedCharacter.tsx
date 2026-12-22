import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { MathUtils, type AnimationClip, type Group, type Object3D } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { BotActingScript, Player } from '../../../types/game';
import type { PoseStore } from '../../../types/pose';
import { aimBone, applyPoseToRig, buildCharacterPoseRig, cloneNeutralPoseFrame, dampPoseFrame } from '../../../pose/poseRetargeter';
import { sampleBotActingScript } from '../../../pose/botActor';
import { prepareCharacter } from '../../characters/characterModel';
import { CHARACTER_MODEL_PATHS, CHARACTER_HEIGHT, SIT_HIP_HEIGHT, SIT_Z, STAND_Z, type PlayerSeat } from './sceneAssets';

type AnimatedFbx = Object3D & { animations?: AnimationClip[] };
type Props = { player: Player; seat: PlayerSeat; isPerforming: boolean; poseStore?: PoseStore; botScript?: BotActingScript | null };

const POSE_STALE_MS = 1500;

/** Sits on the armchair until the player's turn, then stands up and mimics live MediaPipe poses or a looping Grok bot acting script. */
export default function SeatedCharacter({ player, seat, isPerforming, poseStore, botScript }: Props) {
  const source = useLoader(FBXLoader, CHARACTER_MODEL_PATHS[player.characterId] ?? CHARACTER_MODEL_PATHS['man-beach']!) as AnimatedFbx;
  const root = useRef<Group>(null);
  const label = useRef<Group>(null);
  const sit = useRef(isPerforming ? 0 : 1);
  const poseWeight = useRef(0);
  const smoothedPose = useRef(cloneNeutralPoseFrame());

  const rig = useMemo(() => {
    const model = prepareCharacter(source, CHARACTER_HEIGHT);
    return buildCharacterPoseRig(model, source.animations ?? []);
  }, [source]);

  const performRotation = useMemo(() => {
    const standX = seat.x + Math.sin(seat.rotation) * STAND_Z;
    const standZ = seat.z + Math.cos(seat.rotation) * STAND_Z;
    return Math.atan2(-standX, 3.5 - standZ);
  }, [seat.rotation, seat.x, seat.z]);

  useEffect(() => {
    const clips = source.animations ?? [];
    const idle = clips.find((c) => /idle_neutral/i.test(c.name)) ?? clips.find((c) => /idle$/i.test(c.name));
    if (idle) rig.mixer.clipAction(idle).play();
    return () => {
      rig.mixer.stopAllAction();
    };
  }, [rig, source]);

  useFrame((_, delta) => {
    const group = root.current;
    if (!group) return;
    const dt = Math.min(delta, 0.1);

    // Undo last frame's pose so constant animation tracks cannot leave a standing player bent.
    rig.saved.forEach(({ o, p, q }) => {
      o.position.copy(p);
      o.quaternion.copy(q);
    });
    rig.mixer.update(delta);
    rig.saved.forEach(({ o, p, q }) => {
      p.copy(o.position);
      q.copy(o.quaternion);
    });

    sit.current = MathUtils.damp(sit.current, isPerforming ? 0 : 1, 3.5, dt);
    const s = sit.current;
    const forward = MathUtils.lerp(SIT_Z, STAND_Z, Math.min(1, (1 - s) * 1.6));
    group.position.set(
      seat.x + Math.sin(seat.rotation) * forward,
      (SIT_HIP_HEIGHT - rig.hipHeight) * s,
      seat.z + Math.cos(seat.rotation) * forward,
    );
    group.rotation.y = MathUtils.lerp(performRotation, seat.rotation, s);
    group.updateWorldMatrix(true, true);

    if (isPerforming && s < 0.72) {
      if (player.isDemo && botScript && botScript.beats.length > 0) {
        const sampled = sampleBotActingScript(botScript, Date.now());
        if (sampled) {
          dampPoseFrame(smoothedPose.current, sampled.frame, 18, dt);
          poseWeight.current = MathUtils.damp(poseWeight.current, 1, 10, dt);
        } else {
          poseWeight.current = MathUtils.damp(poseWeight.current, 0, 6, dt);
        }
      } else {
        const entry = poseStore?.get(player.id);
        const isFresh = Boolean(entry && entry.frame.active && performance.now() - entry.receivedAt < POSE_STALE_MS);
        if (isFresh && entry) {
          dampPoseFrame(smoothedPose.current, entry.frame, 20, dt);
          poseWeight.current = MathUtils.damp(poseWeight.current, 1, 10, dt);
        } else {
          poseWeight.current = MathUtils.damp(poseWeight.current, 0, 6, dt);
        }
      }

      const mimicBlend = Math.max(0, 1 - s * 1.38) * poseWeight.current;
      if (mimicBlend > 0.005) {
        applyPoseToRig(group, rig, smoothedPose.current, mimicBlend);
      }
    } else {
      poseWeight.current = MathUtils.damp(poseWeight.current, 0, 8, dt);
    }

    if (label.current) {
      const headOffset = isPerforming ? Math.max(-0.25, smoothedPose.current.hipOffset[1]) * (1 - s) * poseWeight.current : 0;
      label.current.position.y = CHARACTER_HEIGHT + 0.15 + headOffset;
    }

    if (s < 0.001) return;

    // Relax the back into the couch before placing legs and arms when seated.
    aimBone(group, rig.abdomen.bone, rig.torso.bone, [0, 1, -0.2], s);
    rig.legs.forEach((leg) => {
      aimBone(group, leg.upper.bone, leg.lower.bone, [leg.side * 0.12, -0.08, 1], s);
      aimBone(group, leg.lower.bone, leg.end, [0, -1, 0.04], s);
      leg.foot.position.copy(leg.foot.parent!.worldToLocal(leg.lower.bone.localToWorld(leg.footOffset.clone())));
    });
    rig.arms.forEach((arm) => {
      aimBone(group, arm.upper.bone, arm.lower.bone, [arm.side * 0.16, -1, 0.18], s);
      aimBone(group, arm.lower.bone, arm.wrist.bone, [-arm.side * 0.12, -0.45, 1], s);
    });
  });

  return (
    <group ref={root} rotation={[0, seat.rotation, 0]}>
      <primitive object={rig.model} />
      <group ref={label}>
        <Html center distanceFactor={5.2} zIndexRange={[5, 0]}>
          <div className={`room-character-nameplate ${isPerforming ? 'is-performing' : ''}`}>
            {player.displayName}{isPerforming ? ' · ACTING' : ''}
          </div>
        </Html>
      </group>
    </group>
  );
}
