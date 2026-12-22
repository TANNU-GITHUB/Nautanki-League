import { Component, Suspense, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Html, OrbitControls, PerspectiveCamera, useProgress } from '@react-three/drei';
import type { BotActingScript, Player } from '../../types/game';
import type { PoseStore } from '../../types/pose';
import { MAX_ROOM_PLAYERS } from '../../constants/game';
import FurnitureAsset from './room/FurnitureAsset';
import SeatedCharacter from './room/SeatedCharacter';
import RoomEnvironment from './room/RoomEnvironment';
import { PLAYER_SEATS, ROOM_MODEL_PATHS } from './room/sceneAssets';

type Props = { players: Player[]; performerId?: string; poseStore?: PoseStore; botScript?: BotActingScript | null };

/** The couch from the supplied 3D pack. */
function Armchair({ x, z, rotation }: { x: number; z: number; rotation: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, rotation, 0]}>
      <FurnitureAsset path={ROOM_MODEL_PATHS.couch} size={[1.25, 0.76, 0.76]} position={[0, 0, -0.03]} />
    </group>
  );
}

function CameraRig() {
  const { width, height } = useThree((state) => state.size);
  // Widen the view on narrow screens so the outer chairs stay in frame.
  const fov = Math.max(36, (2 * Math.atan(0.5 / (width / height)) * 180) / Math.PI);
  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 3.5, 5.9]} fov={fov} near={0.1} far={60} />
      <OrbitControls makeDefault target={[0, 0.65, -0.45]} enablePan={false} enableDamping minDistance={5} maxDistance={8.5}
        minAzimuthAngle={-0.6} maxAzimuthAngle={0.6} minPolarAngle={0.7} maxPolarAngle={1.35} />
    </>
  );
}

function SceneContents({ players, performerId, poseStore, botScript, onReady }: { players: Player[]; performerId?: string; poseStore?: PoseStore; botScript?: BotActingScript | null; onReady: () => void }) {
  useEffect(() => { onReady(); }, [onReady]);
  return (
    <>
      <RoomEnvironment />
      <CameraRig />
      <SceneErrorBoundary onError={() => undefined}>
        <FurnitureAsset path={ROOM_MODEL_PATHS.carpet} size={[4.6, 0.02, 4.6]} position={[0, 0, -0.4]} />
        <FurnitureAsset path={ROOM_MODEL_PATHS.table} size={[0.95, 0.46, 0.95]} position={[0, 0.015, -0.35]} />
        <FurnitureAsset path={ROOM_MODEL_PATHS.plant} size={[0.7, 1.15, 0.7]} position={[-3.4, 0, -2.9]} />
        <FurnitureAsset path={ROOM_MODEL_PATHS.plant} size={[0.7, 1.15, 0.7]} position={[3.4, 0, -2.9]} />
        {PLAYER_SEATS.map((seat, index) => <Armchair key={index} {...seat} />)}
      </SceneErrorBoundary>

      {players.slice(0, MAX_ROOM_PLAYERS).map((player, index) => (
        <SceneErrorBoundary key={player.id} onError={() => undefined}>
          <SeatedCharacter player={player} seat={PLAYER_SEATS[index]!} isPerforming={player.id === performerId} poseStore={poseStore} botScript={player.id === performerId ? botScript : null} />
        </SceneErrorBoundary>
      ))}
    </>
  );
}

function SceneLoadingLabel() {
  const { progress } = useProgress();
  return <Html center><div className="game-room-loading-label">Loading room and characters… {Math.round(progress)}%</div></Html>;
}

class SceneErrorBoundary extends Component<{ children: ReactNode; onError: () => void }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { this.props.onError(); }
  render() { return this.state.hasError ? null : this.props.children; }
}

/** GTA-style 3D living room with visible couches/table and contestants seated facing inward. */
export default function GameRoomScene({ players, performerId, poseStore, botScript }: Props) {
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneError, setSceneError] = useState('');
  const visiblePlayers = players.slice(0, MAX_ROOM_PLAYERS);
  const playersKey = visiblePlayers.map((player) => `${player.id}:${player.displayName}:${player.characterId}`).join('|');
  const handleReady = useCallback(() => setSceneReady(true), []);
  const handleError = () => {
    setSceneReady(false);
    setSceneError('The 3D scene could not load. Check that the /models files are present.');
  };


  return (
    <div className="game-room-scene">
      <div className={`game-room-canvas ${sceneReady ? 'is-visible' : ''}`}>
        <SceneErrorBoundary key={playersKey} onError={handleError}>
          <Canvas shadows dpr={[1, 1.6]} gl={{ antialias: true, alpha: false }}>
            <Suspense fallback={<SceneLoadingLabel />}>
              <SceneContents players={visiblePlayers} performerId={performerId} poseStore={poseStore} botScript={botScript} onReady={handleReady} />
            </Suspense>
          </Canvas>
        </SceneErrorBoundary>
      </div>
      <div className={`game-room-loading ${sceneReady ? 'is-hidden' : ''}`}>
        <span className="room-loading-dot" />
        <span>{sceneError || 'Preparing the 3D living room…'}</span>
      </div>
    </div>
  );
}
