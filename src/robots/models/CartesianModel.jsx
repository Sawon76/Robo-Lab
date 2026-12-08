import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { JOINT_COLORS, MACHINE_PALETTE } from '../../constants/jointColors.js';
import { fk } from '../../kinematics/cartesian.js';
import {
  CableTube,
  pbrProps,
  RobotPart,
  ServoMotor,
  TwoFingerGripper,
} from '../../components/three/MechanicalParts.jsx';

const COLUMN_COORDS = [
  [-1.24, -1.04],
  [1.24, -1.04],
  [-1.24, 1.04],
  [1.24, 1.04],
];

/**
 * High-speed CNC router spindle & fluted end-mill whose tip sits at z = -0.20 m below wrist.
 */
function CncSpindleTool({ toolDiameterMm = 6, spindleOn = false, selected = false, opacity = 1 }) {
  const bitRef = useRef(null);
  const visualRadius = Math.max(0.008, (toolDiameterMm * 0.006) / 2);

  useFrame((_, delta) => {
    if (bitRef.current && spindleOn) {
      bitRef.current.rotation.z += Math.min(delta, 0.05) * 32;
    }
  });

  return (
    <group>
      {/* Wrist mounting flange */}
      <mesh position={[0, 0, -0.015]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.045, 0.045, 0.03, 20]} />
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

      {/* Anodized spindle motor barrel */}
      <mesh position={[0, 0, -0.068]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.042, 0.042, 0.078, 24]} />
        <meshStandardMaterial
          {...pbrProps({
            color: '#1e293b',
            roughness: 0.35,
            metalness: 0.72,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Spindle status ring */}
      <mesh position={[0, 0, -0.095]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.044, 0.044, 0.014, 24]} />
        <meshStandardMaterial
          color={spindleOn ? '#059669' : '#64748b'}
          emissive={spindleOn ? '#059669' : '#000000'}
          emissiveIntensity={spindleOn ? 0.45 : 0}
          roughness={0.35}
          metalness={0.3}
          transparent={opacity < 0.99}
          opacity={opacity}
        />
      </mesh>

      {/* Hex ER collet nut */}
      <mesh position={[0, 0, -0.12]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.025, 0.022, 0.028, 6]} />
        <meshStandardMaterial
          {...pbrProps({
            color: MACHINE_PALETTE.darkFrame,
            roughness: 0.35,
            metalness: 0.85,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Rotating carbide end-mill bit (tip exactly at z = -0.20 m) */}
      <group ref={bitRef} position={[0, 0, -0.167]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[visualRadius, visualRadius, 0.066, 16]} />
          <meshStandardMaterial
            {...pbrProps({
              color: '#e2e8f0',
              roughness: 0.18,
              metalness: 0.94,
              selected,
              opacity,
            })}
          />
        </mesh>
        {/* Spiral flute visual marker */}
        <mesh position={[visualRadius * 0.55, 0, -0.012]} rotation={[Math.PI / 2, 0, 0]}>
          <boxGeometry args={[visualRadius * 0.6, visualRadius * 0.4, 0.04]} />
          <meshStandardMaterial color="#475569" roughness={0.3} metalness={0.8} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * FDM 3D printer extruder & brass hotend nozzle whose tip sits at z = -0.20 m below wrist.
 */
function PrinterExtruderTool({ spindleOn = false, selected = false, opacity = 1 }) {
  return (
    <group>
      {/* Extruder carriage mount */}
      <mesh position={[0, 0, -0.025]} castShadow>
        <boxGeometry args={[0.09, 0.08, 0.05]} />
        <meshStandardMaterial
          {...pbrProps({
            color: '#1e293b',
            roughness: 0.45,
            metalness: 0.65,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Finned aluminum heatsink */}
      <mesh position={[0, 0, -0.09]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.028, 0.028, 0.078, 18]} />
        <meshStandardMaterial
          {...pbrProps({
            color: MACHINE_PALETTE.brushedSteel,
            roughness: 0.25,
            metalness: 0.88,
            selected,
            opacity,
          })}
        />
      </mesh>

      {/* Heater block */}
      <mesh position={[0, 0, -0.15]} castShadow>
        <boxGeometry args={[0.044, 0.044, 0.036]} />
        <meshStandardMaterial
          color={spindleOn ? '#ea580c' : '#94a3b8'}
          emissive={spindleOn ? '#ea580c' : '#000000'}
          emissiveIntensity={spindleOn ? 0.35 : 0}
          roughness={0.35}
          metalness={0.7}
          transparent={opacity < 0.99}
          opacity={opacity}
        />
      </mesh>

      {/* Conical brass nozzle tapering to tip at z = -0.20 m */}
      <mesh position={[0, 0, -0.184]} rotation={[-Math.PI / 2, 0, 0]} castShadow>
        <coneGeometry args={[0.016, 0.032, 16]} />
        <meshStandardMaterial
          {...pbrProps({
            color: '#d97706',
            roughness: 0.28,
            metalness: 0.9,
            selected,
            opacity,
          })}
        />
      </mesh>
    </group>
  );
}

export default function CartesianModel({
  q,
  selectedPartId,
  onSelectPart,
  opacity = 1,
  gripOpen = 0.032,
  toolMode = 'gripper',
  toolDiameterMm = 6,
  spindleOn = false,
}) {
  const { position: wrist } = fk(q);
  const bridgeZ = 1.98;
  const ramLength = 1.82;

  return (
    <group>
      {/* Stationary Gantry Frame */}
      <RobotPart partId="base" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
        {COLUMN_COORDS.map(([cx, cy], idx) => (
          <group key={idx} position={[cx, cy, 0]}>
            {/* Bolted base plate */}
            <mesh position={[0, 0, 0.02]} castShadow receiveShadow>
              <boxGeometry args={[0.2, 0.2, 0.04]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.castIron,
                  roughness: 0.72,
                  metalness: 0.35,
                  selected: selectedPartId === 'base',
                  opacity,
                })}
              />
            </mesh>
            {/* Vertical steel column */}
            <mesh position={[0, 0, 0.97]} castShadow receiveShadow>
              <boxGeometry args={[0.1, 0.1, 1.86]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.darkFrame,
                  roughness: 0.55,
                  metalness: 0.5,
                  selected: selectedPartId === 'base',
                  opacity,
                })}
              />
            </mesh>
          </group>
        ))}

        {/* Longitudinal side beams along X */}
        {[-1.04, 1.04].map((ry, idx) => (
          <group key={idx} position={[0, ry, 1.88]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[2.62, 0.11, 0.11]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.castIron,
                  roughness: 0.6,
                  metalness: 0.45,
                  selected: selectedPartId === 'base',
                  opacity,
                })}
              />
            </mesh>
            {/* Precision linear guide rails for J1 (X) */}
            <mesh position={[0, 0, 0.068]} castShadow>
              <boxGeometry args={[2.46, 0.035, 0.026]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.steel,
                  roughness: 0.2,
                  metalness: 0.9,
                  selected: selectedPartId === 'base',
                  opacity,
                })}
              />
            </mesh>
            {/* J1 color indicator stripe */}
            <mesh position={[0, ry > 0 ? -0.058 : 0.058, 0]}>
              <boxGeometry args={[2.3, 0.01, 0.03]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: JOINT_COLORS[0].hex,
                  roughness: 0.4,
                  metalness: 0.25,
                  selected: selectedPartId === 'base',
                  opacity,
                })}
              />
            </mesh>
          </group>
        ))}

        {/* Cross tie-beams at gantry ends */}
        {[-1.24, 1.24].map((rx, idx) => (
          <mesh key={idx} position={[rx, 0, 1.88]} castShadow receiveShadow>
            <boxGeometry args={[0.1, 2.0, 0.09]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.darkFrame,
                roughness: 0.6,
                metalness: 0.45,
                selected: selectedPartId === 'base',
                opacity,
              })}
            />
          </mesh>
        ))}

        {/* X-Axis Drive Motor */}
        <ServoMotor
          position={[1.34, -1.04, 1.9]}
          rotation={[0, Math.PI / 2, 0]}
          accentColor={JOINT_COLORS[0].hex}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
      </RobotPart>

      {/* J1: X-Axis Moving Overhead Bridge */}
      <RobotPart
        partId="xCarriage"
        selectedPartId={selectedPartId}
        onSelectPart={onSelectPart}
        position={[wrist.x, 0, bridgeZ]}
      >
        {/* Bridge cross beam */}
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.16, 2.18, 0.1]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.darkFrame,
              roughness: 0.45,
              metalness: 0.6,
              selected: selectedPartId === 'xCarriage',
              opacity,
            })}
          />
        </mesh>
        {/* Linear Y guide rail */}
        <mesh position={[0.09, 0, 0]} castShadow>
          <boxGeometry args={[0.028, 1.92, 0.036]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.steel,
              roughness: 0.2,
              metalness: 0.9,
              selected: selectedPartId === 'xCarriage',
              opacity,
            })}
          />
        </mesh>
        {/* J2 accent rail stripe */}
        <mesh position={[-0.084, 0, 0]}>
          <boxGeometry args={[0.01, 1.85, 0.03]} />
          <meshStandardMaterial
            {...pbrProps({
              color: JOINT_COLORS[1].hex,
              roughness: 0.35,
              metalness: 0.3,
              selected: selectedPartId === 'xCarriage',
              opacity,
            })}
          />
        </mesh>
        {/* Y-Axis Drive Motor */}
        <ServoMotor
          position={[0, 1.16, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          radius={0.048}
          length={0.13}
          accentColor={JOINT_COLORS[1].hex}
          selected={selectedPartId === 'xCarriage'}
          opacity={opacity}
        />
      </RobotPart>

      {/* J2: Y-Axis Moving Cross Carriage */}
      <RobotPart
        partId="yCarriage"
        selectedPartId={selectedPartId}
        onSelectPart={onSelectPart}
        position={[wrist.x, wrist.y, bridgeZ]}
      >
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.24, 0.22, 0.18]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.castIron,
              roughness: 0.5,
              metalness: 0.55,
              selected: selectedPartId === 'yCarriage',
              opacity,
            })}
          />
        </mesh>
        <mesh position={[0, 0, 0.1]}>
          <boxGeometry args={[0.18, 0.18, 0.03]} />
          <meshStandardMaterial
            {...pbrProps({
              color: JOINT_COLORS[1].hex,
              roughness: 0.35,
              metalness: 0.3,
              selected: selectedPartId === 'yCarriage',
              opacity,
            })}
          />
        </mesh>
      </RobotPart>

      {/* J3: Z-Axis Vertical Ram */}
      <RobotPart
        partId="zQuill"
        selectedPartId={selectedPartId}
        onSelectPart={onSelectPart}
        position={[wrist.x, wrist.y, wrist.z]}
      >
        <mesh position={[0, 0, ramLength / 2]} castShadow receiveShadow>
          <boxGeometry args={[0.095, 0.095, ramLength]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.steel,
              roughness: 0.25,
              metalness: 0.85,
              selected: selectedPartId === 'zQuill',
              opacity,
            })}
          />
        </mesh>
        {/* J3 Emerald linear track */}
        <mesh position={[0.052, 0, ramLength / 2]}>
          <boxGeometry args={[0.012, 0.04, ramLength - 0.08]} />
          <meshStandardMaterial
            {...pbrProps({
              color: JOINT_COLORS[2].hex,
              roughness: 0.35,
              metalness: 0.3,
              selected: selectedPartId === 'zQuill',
              opacity,
            })}
          />
        </mesh>
        {/* Top Z servo motor */}
        <ServoMotor
          position={[0, 0, ramLength + 0.07]}
          radius={0.044}
          length={0.13}
          accentColor={JOINT_COLORS[2].hex}
          selected={selectedPartId === 'zQuill'}
          opacity={opacity}
        />
      </RobotPart>

      {/* Dynamic umbilical cable from fixed frame to Y-carriage */}
      <CableTube
        points={[
          [-1.24, -1.04, 1.92],
          [(wrist.x - 1.24) * 0.5, -1.04, 2.25],
          [wrist.x, -1.04, 2.08],
          [wrist.x, (wrist.y - 1.04) * 0.5, 2.18],
          [wrist.x, wrist.y, bridgeZ + 0.1],
        ]}
        opacity={opacity}
      />

      {/* End-Effector Toolhead hanging below wrist point */}
      <RobotPart
        partId="gripper"
        selectedPartId={selectedPartId}
        onSelectPart={onSelectPart}
        position={[wrist.x, wrist.y, wrist.z]}
      >
        {toolMode === 'router' ? (
          <CncSpindleTool
            toolDiameterMm={toolDiameterMm}
            spindleOn={spindleOn}
            selected={selectedPartId === 'gripper'}
            opacity={opacity}
          />
        ) : toolMode === 'printer' ? (
          <PrinterExtruderTool
            spindleOn={spindleOn}
            selected={selectedPartId === 'gripper'}
            opacity={opacity}
          />
        ) : (
          <TwoFingerGripper
            gripOpen={gripOpen}
            selected={selectedPartId === 'gripper'}
            opacity={opacity}
          />
        )}
      </RobotPart>
    </group>
  );
}
