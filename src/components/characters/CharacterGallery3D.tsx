import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { AnimationMixer, type AnimationClip, type Group, type Object3D } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { CHARACTERS } from '../../data/characters';
import { prepareCharacter } from './characterModel';

type AnimatedFbx = Object3D & { animations?: AnimationClip[] };

const ZOOM = 100; // pixels per world unit

function GalleryModel({ source, position, height, selected }: { source: AnimatedFbx; position: [number, number, number]; height: number; selected: boolean }) {
  const root = useRef<Group | null>(null);
  const model = useMemo(() => prepareCharacter(source, 1), [source]);
  const mixer = useMemo(() => new AnimationMixer(model), [model]);
  useEffect(() => {
    const clips = source.animations ?? [];
    const idle = clips.find((c) => /idle_neutral/i.test(c.name)) ?? clips.find((c) => /idle$/i.test(c.name));
    if (idle) mixer.clipAction(idle).play();
    return () => { mixer.stopAllAction(); };
  }, [mixer, source]);
  useFrame((state, delta) => {
    mixer.update(delta);
    if (root.current) root.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.6) * (selected ? 0.35 : 0.08);
  });
  return (
    <group position={position}>
      <mesh scale={[height * 0.19, height * 0.025, 1]} position={[0, 0, -1]}>
        <circleGeometry args={[1, 32]} />
        <meshBasicMaterial color={selected ? '#FFD23F' : '#2f3a5c'} />
      </mesh>
      <group ref={root} scale={height}><primitive object={model} /></group>
    </group>
  );
}

function GalleryScene({ selectedId }: { selectedId: string }) {
  const sources = useLoader(FBXLoader, CHARACTERS.map((character) => character.model)) as AnimatedFbx[];
  const size = useThree((state) => state.size);
  // Each model is fitted into its own cell of the 4 x 2 button grid, below the name label.
  const width = size.width / ZOOM;
  const rowHeight = size.height / ZOOM / 2;
  const height = Math.min(rowHeight - 0.74, (width / 4) * 1.7);
  return (
    <>
      <color attach="background" args={['#14192b']} />
      <ambientLight intensity={1.35} />
      <hemisphereLight args={['#fff6dd', '#3a1a2a', 0.9]} />
      <directionalLight position={[-4, 6, 8]} intensity={1.8} color="#fff7e2" />
      <directionalLight position={[5, 3, -4]} intensity={0.7} color="#00e5ff" />
      {CHARACTERS.map((character, index) => (
        <GalleryModel
          key={character.id}
          source={sources[index]!}
          position={[((index % 4) + 0.5) * (width / 4) - width / 2, rowHeight - (Math.floor(index / 4) + 1) * rowHeight + 0.12, 0]}
          height={height}
          selected={character.id === selectedId}
        />
      ))}
    </>
  );
}

function GalleryLoading() {
  return <Html center><div className="character-gallery-loading">Loading all eight supplied characters…</div></Html>;
}

export default function CharacterGallery3D({ selectedId, onSelect }: { selectedId: string; onSelect: (characterId: string) => void }) {
  return (
    <div className="character-gallery-wrap">
      <div className="character-gallery-scene">
        <Canvas orthographic camera={{ position: [0, 0, 10], zoom: ZOOM, near: 0.1, far: 40 }} dpr={[1, 1.5]} gl={{ antialias: true, alpha: false }}>
          <Suspense fallback={<GalleryLoading />}><GalleryScene selectedId={selectedId} /></Suspense>
        </Canvas>
      </div>
      <div className="character-gallery-hit-grid" aria-label="Choose one of eight 3D characters">
        {CHARACTERS.map((character, index) => (
          <button
            key={character.id}
            type="button"
            className={`character-gallery-hit ${character.id === selectedId ? 'is-active' : ''}`}
            onClick={() => onSelect(character.id)}
            aria-pressed={character.id === selectedId}
            aria-label={`Choose ${character.group.toLowerCase()} ${character.name} character`}
          >
            <span className="character-gallery-label">
              <b>{character.name}</b>
              <small>{character.group} · {character.detail}</small>
            </span>
            <span className="character-gallery-number">0{index + 1}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
