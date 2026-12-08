import { getRobotConfig } from '../../robots/index.js';

/**
 * Renders task-specific physical industrial fixtures (pick station, place station)
 * and the moving workpiece below the wrist point.
 * Gripper pads sit ~0.125 m below the wrist point, so workpiece center is placed at z - 0.125.
 */
export default function TaskSceneProps({
  robotId,
  partPos,
  holdingPart = false,
  visible = true,
}) {
  if (!visible) return null;

  const config = getRobotConfig(robotId);
  const { pick, place } = config.task;

  const pickTableTop = Math.max(0.04, pick.z - 0.155);
  const placeTableTop = Math.max(0.04, place.z - 0.155);

  const workpieceZ = (partPos ? partPos.z : pick.z) - 0.125;
  const workpieceX = partPos ? partPos.x : pick.x;
  const workpieceY = partPos ? partPos.y : pick.y;

  return (
    <group>
      {/* Pick Station Pedestal / Fixture */}
      <group position={[pick.x, pick.y, 0]}>
        <mesh position={[0, 0, pickTableTop / 2]} castShadow receiveShadow>
          <boxGeometry args={[0.32, 0.32, pickTableTop]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.65} metalness={0.2} />
        </mesh>
        <mesh position={[0, 0, pickTableTop + 0.008]} receiveShadow>
          <boxGeometry args={[0.26, 0.26, 0.016]} />
          <meshStandardMaterial
            color={robotId === 'scara' ? '#047857' : '#475569'}
            roughness={0.5}
            metalness={0.35}
          />
        </mesh>
      </group>

      {/* Place Station Pedestal / Fixture */}
      <group position={[place.x, place.y, 0]}>
        <mesh position={[0, 0, placeTableTop / 2]} castShadow receiveShadow>
          <boxGeometry args={[0.34, 0.34, placeTableTop]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.65} metalness={0.2} />
        </mesh>
        <mesh position={[0, 0, placeTableTop + 0.008]} receiveShadow>
          <boxGeometry args={[0.28, 0.28, 0.016]} />
          <meshStandardMaterial
            color={robotId === 'scara' ? '#065f46' : robotId === 'spherical' ? '#0369a1' : '#334155'}
            roughness={0.45}
            metalness={0.35}
          />
        </mesh>
      </group>

      {/* Moving Workpiece */}
      <group position={[workpieceX, workpieceY, Math.max(0.03, workpieceZ)]}>
        {robotId === 'cylindrical' ? (
          // Cylindrical steel billet for Machine Tending
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.026, 0.026, 0.075, 20]} />
            <meshStandardMaterial
              color={holdingPart ? '#d97706' : '#64748b'}
              roughness={0.28}
              metalness={0.85}
            />
          </mesh>
        ) : robotId === 'articulated' ? (
          // Carton box for Palletizing
          <mesh castShadow>
            <boxGeometry args={[0.075, 0.075, 0.068]} />
            <meshStandardMaterial
              color={holdingPart ? '#b45309' : '#c2854c'}
              roughness={0.8}
              metalness={0.05}
            />
          </mesh>
        ) : robotId === 'scara' ? (
          // SMT IC module package for PCB Assembly
          <mesh castShadow>
            <boxGeometry args={[0.055, 0.055, 0.036]} />
            <meshStandardMaterial
              color={holdingPart ? '#0284c7' : '#1e293b'}
              roughness={0.4}
              metalness={0.3}
            />
          </mesh>
        ) : (
          // Machined billet / die casting for Cartesian & Spherical
          <mesh castShadow>
            <boxGeometry args={[0.062, 0.054, 0.06]} />
            <meshStandardMaterial
              color={robotId === 'spherical' ? '#ea580c' : '#0284c7'}
              roughness={0.35}
              metalness={0.6}
            />
          </mesh>
        )}
      </group>
    </group>
  );
}
