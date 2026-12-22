import { Suspense, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { Canvas, useFrame, useLoader } from '@react-three/fiber';
import { Html, useAnimations } from '@react-three/drei';
import { LoopRepeat, type AnimationClip, type Group, type Object3D } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { prepareCharacter } from './characterModel';
import { CHARACTERS, CHARACTER_MODEL_PATHS } from '../../data/characters';

const ACTION_CLIP_PATTERNS: Record<string, RegExp[]> = {
  idle: [/idle_neutral/i, /idle/i],
  wave: [/wave/i, /interact/i, /idle/i],
  dance: [/interact/i, /idle_neutral/i, /idle/i],
  jump: [/roll/i, /run/i, /idle/i],
  cheer: [/wave/i, /interact/i, /idle/i],
};

type AnimatedFbx = Object3D & { animations?: AnimationClip[] };

function PreviewModel({ characterId, actionName = 'idle' }: { characterId: string; actionName?: string }) {
  const source = useLoader(FBXLoader, CHARACTER_MODEL_PATHS[characterId] ?? CHARACTER_MODEL_PATHS['man-beach']) as AnimatedFbx;
  const group = useRef<Group | null>(null);
  const model = useMemo(() => prepareCharacter(source, 1.82), [source]);

  const { actions, names } = useAnimations(source.animations ?? [], group);

  useEffect(() => {
    const patterns = ACTION_CLIP_PATTERNS[actionName] ?? ACTION_CLIP_PATTERNS.idle!;
    const selectedName = patterns.map((pattern) => names.find((name) => pattern.test(name))).find(Boolean);
    const action = selectedName ? actions[selectedName] : undefined;
    if (!action) return;
    action.reset().setLoop(LoopRepeat, Infinity).fadeIn(0.2).play();
    return () => { action.fadeOut(0.18); };
  }, [actionName, actions, names]);

  useFrame((state) => {
    if (group.current) group.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.6) * 0.25;
  });

  return <group ref={group}><primitive object={model} /></group>;
}

function PreviewLoading() {
  return <Html center><span className="character-preview-loading">Loading character…</span></Html>;
}

export default function CharacterPreview3D({ characterId, actionName = 'idle', className = '' }: {
  characterId: string;
  actionName?: string;
  className?: string;
}) {
  const character = CHARACTERS.find((item) => item.id === characterId) ?? CHARACTERS[0];
  return (
    <div className={`character-preview-3d ${className}`} style={{ '--preview-accent': character.color } as CSSProperties}>
      <Canvas onCreated={({ camera }) => camera.lookAt(0, 0.92, 0)} shadows dpr={[1, 1.35]} camera={{ position: [0, 1.2, 4.25], fov: 34 }} gl={{ antialias: true, alpha: true }}>
        <ambientLight intensity={1.35} />
        <hemisphereLight args={['#fff5dc', '#3a2232', 1.15]} />
        <directionalLight position={[-3, 5, 4]} intensity={2.1} castShadow />
        <directionalLight position={[3, 2, -3]} intensity={0.75} color="#00e5ff" />
        <mesh position={[0, -0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[0.72, 48]} />
          <meshStandardMaterial color="#2a3250" roughness={0.78} />
        </mesh>
        <Suspense fallback={<PreviewLoading />}><PreviewModel characterId={characterId} actionName={actionName} /></Suspense>
      </Canvas>
      <div className="character-preview-floor-glow" />
    </div>
  );
}
