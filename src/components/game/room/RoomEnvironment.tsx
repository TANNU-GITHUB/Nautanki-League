/** Warm, enclosed living-room environment for the real-time 3D game scene. */
export default function RoomEnvironment() {
  return (
    <>
      <color attach="background" args={['#c8d5cf']} />
      <fog attach="fog" args={['#c8d5cf', 20, 38]} />
      <ambientLight intensity={1.0} color="#fff1df" />
      <hemisphereLight args={['#f7efe1', '#5d5149', 1.05]} />
      <directionalLight
        position={[-5, 10, 7]}
        intensity={2.15}
        color="#fff0d6"
        castShadow
        shadow-mapSize-width={1536}
        shadow-mapSize-height={1536}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
        shadow-bias={-0.00018}
      />
      <directionalLight position={[6, 6, -5]} intensity={1.15} color="#d9e6dc" />
      <pointLight position={[0, 6.2, 0]} intensity={0.72} distance={16} color="#ffd6a2" />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]} receiveShadow>
        <planeGeometry args={[9, 10]} />
        <meshStandardMaterial color="#9a795f" roughness={0.88} />
      </mesh>
      {([[0, -3.5, 0, 9], [-4.5, 0, Math.PI / 2, 10], [4.5, 0, -Math.PI / 2, 10]] as const).map(([x, z, turn, width]) => (
        <group key={x} position={[x, 0, z]} rotation={[0, turn, 0]}>
          <mesh position={[0, 1.7, 0]} receiveShadow>
            <planeGeometry args={[width, 3.4]} />
            <meshStandardMaterial color={x ? '#c7c4b3' : '#d7d0bd'} roughness={0.96} />
          </mesh>
          <mesh position={[0, 0.06, 0.02]}>
            <boxGeometry args={[width, 0.12, 0.04]} />
            <meshStandardMaterial color="#765c4b" />
          </mesh>
        </group>
      ))}
      {/* Window: frame, glass and crossbars. */}
      <group position={[0, 1.85, -3.47]}>
        {([[2.14, 1.34, '#765b48', 0], [2, 1.2, '#91aeb0', 0.01], [0.06, 1.2, '#765b48', 0.02], [2, 0.06, '#765b48', 0.02]] as const).map(([w, h, color, depth], i) => (
          <mesh key={i} position={[0, 0, depth]}>
            <planeGeometry args={[w, h]} />
            <meshStandardMaterial color={color} roughness={0.7} />
          </mesh>
        ))}
      </group>
    </>
  );
}
