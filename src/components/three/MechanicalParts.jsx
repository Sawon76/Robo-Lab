import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { MACHINE_PALETTE } from '../../constants/jointColors.js';

/**
 * Clickable, highlightable wrapper for any named mechanical sub-assembly.
 * Supports click-to-inspect and transparent see-through mode.
 */
export function RobotPart({
  partId,
  selectedPartId,
  onSelectPart,
  children,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
}) {
  const isSelected = selectedPartId === partId;

  return (
    <group
      position={position}
      rotation={rotation}
      onClick={(e) => {
        if (onSelectPart) {
          e.stopPropagation();
          onSelectPart(partId);
        }
      }}
      onPointerOver={(e) => {
        if (onSelectPart) {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
        }
      }}
      onPointerOut={() => {
        if (onSelectPart) {
          document.body.style.cursor = 'auto';
        }
      }}
    >
      {children}
      {isSelected && (
        <mesh scale={[1.01, 1.01, 1.01]} visible={false}>
          <boxGeometry args={[0.01, 0.01, 0.01]} />
        </mesh>
      )}
    </group>
  );
}

/**
 * Shared PBR material props helper that applies highlight emissive tint and see-through opacity.
 */
export function pbrProps({
  color,
  roughness = 0.45,
  metalness = 0.5,
  selected = false,
  opacity = 1,
}) {
  const transparent = opacity < 0.99;
  return {
    color,
    roughness,
    metalness,
    transparent,
    opacity,
    depthWrite: !transparent,
    emissive: selected ? '#0284c7' : '#000000',
    emissiveIntensity: selected ? 0.38 : 0,
  };
}

/**
 * Heavy bolted circular pedestal base sitting flush on z = 0 (Z-up robotics space).
 */
export function BoltedBase({
  radius = 0.28,
  height = 0.14,
  boltCount = 8,
  selected = false,
  opacity = 1,
}) {
  const bolts = useMemo(() => {
    const items = [];
    const boltRadius = radius * 0.82;
    for (let i = 0; i < boltCount; i++) {
      const ang = (i / boltCount) * Math.PI * 2;
      items.push({
        x: Math.cos(ang) * boltRadius,
        y: Math.sin(ang) * boltRadius,
      });
    }
    return items;
  }, [radius, boltCount]);

  return (
    <group>
      {/* Floor mounting flange */}
      <mesh position={[0, 0, 0.02]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius * 1.04, 0.04, 32]} />
        <meshStandardMaterial
          {...pbrProps({
            color: MACHINE_PALETTE.castIron,
            roughness: 0.72,
            metalness: 0.35,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Main machined pedestal drum */}
      <mesh
        position={[0, 0, 0.04 + height * 0.5]}
        rotation={[Math.PI / 2, 0, 0]}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[radius * 0.64, radius * 0.74, height, 28]} />
        <meshStandardMaterial
          {...pbrProps({
            color: MACHINE_PALETTE.darkFrame,
            roughness: 0.55,
            metalness: 0.45,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Hex socket cap anchor bolts */}
      {bolts.map((b, idx) => (
        <mesh
          key={idx}
          position={[b.x, b.y, 0.048]}
          rotation={[Math.PI / 2, 0, 0]}
          castShadow
        >
          <cylinderGeometry args={[0.016, 0.016, 0.02, 6]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.steel,
              roughness: 0.24,
              metalness: 0.88,
              selected,
              opacity,
            })}
          />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Industrial AC servo motor with finned stator body, rear encoder cap, and accent ring.
 * Default orientation: motor shaft points along +Z in local space.
 */
export function ServoMotor({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  radius = 0.055,
  length = 0.14,
  accentColor = '#0284c7',
  selected = false,
  opacity = 1,
}) {
  return (
    <group position={position} rotation={rotation}>
      {/* Main motor housing */}
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius, length, 20]} />
        <meshStandardMaterial
          {...pbrProps({
            color: '#1e293b',
            roughness: 0.45,
            metalness: 0.6,
            selected,
            opacity,
          })}
        />
      </mesh>
      {/* Joint color identification collar */}
      <mesh
        position={[0, 0, length * 0.36]}
        rotation={[Math.PI / 2, 0, 0]}
        castShadow
      >
        <cylinderGeometry args={[radius * 1.06, radius * 1.06, length * 0.2, 20]} />
        <meshStandardMaterial
          {...pbrProps({
            color: accentColor,
            roughness: 0.35,
            metalness: 0.3,
            selected,
            opacity,
          })}
        />
      </mesh>
      {/* Rear encoder cap */}
      <mesh
        position={[0, 0, -length * 0.56]}
        rotation={[Math.PI / 2, 0, 0]}
        castShadow
      >
        <cylinderGeometry args={[radius * 0.82, radius * 0.92, length * 0.22, 16]} />
        <meshStandardMaterial
          {...pbrProps({
            color: MACHINE_PALETTE.copperAccent,
            roughness: 0.32,
            metalness: 0.82,
            selected,
            opacity,
          })}
        />
      </mesh>
    </group>
  );
}

/**
 * Machined slewing / harmonic-drive bearing collar aligned with local Z axis.
 */
export function BearingCollar({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  outerRadius = 0.12,
  thickness = 0.05,
  accentColor = '#0284c7',
  selected = false,
  opacity = 1,
}) {
  return (
    <group position={position} rotation={rotation}>
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[outerRadius, outerRadius, thickness, 28]} />
        <meshStandardMaterial
          {...pbrProps({
            color: MACHINE_PALETTE.brushedSteel,
            roughness: 0.25,
            metalness: 0.85,
            selected,
            opacity,
          })}
        />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[outerRadius * 1.03, outerRadius * 1.03, thickness * 0.36, 28]} />
        <meshStandardMaterial
          {...pbrProps({
            color: accentColor,
            roughness: 0.35,
            metalness: 0.35,
            selected,
            opacity,
          })}
        />
      </mesh>
    </group>
  );
}

/**
 * Smooth braided umbilical cable routed through a list of [x, y, z] control points.
 */
export function CableTube({ points, radius = 0.013, opacity = 1 }) {
  const geometry = useMemo(() => {
    const vectors = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(vectors);
    return new THREE.TubeGeometry(curve, 24, radius, 8, false);
  }, [points, radius]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <mesh geometry={geometry} castShadow>
      <meshStandardMaterial
        color={MACHINE_PALETTE.cableDark}
        roughness={0.8}
        metalness={0.1}
        transparent={opacity < 0.99}
        opacity={opacity}
        depthWrite={opacity >= 0.99}
      />
    </mesh>
  );
}

/**
 * Two-finger parallel gripper hanging VERTICALLY DOWNWARD (-Z in robotics space)
 * directly below the wrist point at [0, 0, 0] of its local group.
 * Also renders a subtle wrist center marker at [0, 0, 0] to show where the work envelope is measured.
 */
export function TwoFingerGripper({
  position = [0, 0, 0],
  gripOpen = 0.032,
  selected = false,
  opacity = 1,
}) {
  const fingerOffset = 0.022 + gripOpen * 0.5;

  return (
    <group position={position}>
      {/* Wrist-point center indicator (where work envelope is measured) */}
      <mesh>
        <sphereGeometry args={[0.026, 16, 16]} />
        <meshStandardMaterial
          {...pbrProps({
            color: '#0f172a',
            roughness: 0.25,
            metalness: 0.85,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Wrist adapter flange */}
      <mesh position={[0, 0, -0.025]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.042, 0.036, 0.03, 20]} />
        <meshStandardMaterial
          {...pbrProps({
            color: MACHINE_PALETTE.steel,
            roughness: 0.25,
            metalness: 0.88,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Parallel-jaw actuator body */}
      <mesh position={[0, 0, -0.062]} castShadow receiveShadow>
        <boxGeometry args={[0.11, 0.052, 0.044]} />
        <meshStandardMaterial
          {...pbrProps({
            color: MACHINE_PALETTE.darkFrame,
            roughness: 0.45,
            metalness: 0.65,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Left finger */}
      <group position={[-fingerOffset, 0, -0.115]}>
        <mesh castShadow>
          <boxGeometry args={[0.016, 0.026, 0.068]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.brushedSteel,
              roughness: 0.25,
              metalness: 0.85,
              selected,
              opacity,
            })}
          />
        </mesh>
        {/* Rubberized grip pad */}
        <mesh position={[0.008, 0, -0.018]}>
          <boxGeometry args={[0.005, 0.024, 0.028]} />
          <meshStandardMaterial
            {...pbrProps({
              color: '#b45309',
              roughness: 0.85,
              metalness: 0.1,
              selected,
              opacity,
            })}
          />
        </mesh>
      </group>

      {/* Right finger */}
      <group position={[fingerOffset, 0, -0.115]}>
        <mesh castShadow>
          <boxGeometry args={[0.016, 0.026, 0.068]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.brushedSteel,
              roughness: 0.25,
              metalness: 0.85,
              selected,
              opacity,
            })}
          />
        </mesh>
        <mesh position={[-0.008, 0, -0.018]}>
          <boxGeometry args={[0.005, 0.024, 0.028]} />
          <meshStandardMaterial
            {...pbrProps({
              color: '#b45309',
              roughness: 0.85,
              metalness: 0.1,
              selected,
              opacity,
            })}
          />
        </mesh>
      </group>
    </group>
  );
}
