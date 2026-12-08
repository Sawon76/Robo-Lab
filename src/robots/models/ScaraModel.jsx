import { JOINT_COLORS, MACHINE_PALETTE } from '../../constants/jointColors.js';
import { fk, L1, L2 } from '../../kinematics/scara.js';
import { degToRad } from '../../kinematics/math.js';
import {
  BearingCollar,
  BoltedBase,
  CableTube,
  pbrProps,
  RobotPart,
  ServoMotor,
  TwoFingerGripper,
} from '../../components/three/MechanicalParts.jsx';

export default function ScaraModel({
  q,
  selectedPartId,
  onSelectPart,
  opacity = 1,
  gripOpen = 0.032,
}) {
  const [t1Deg, t2Deg, z] = q;
  const t1Rad = degToRad(t1Deg);
  const t2Rad = degToRad(t2Deg);
  const { position: wrist } = fk(q);

  const arm1Z = 1.24;
  const arm2Z = 1.12;
  const quillLength = 1.05;

  return (
    <group>
      {/* Stationary Bolted Pedestal Mast */}
      <RobotPart partId="base" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
        <BoltedBase
          radius={0.32}
          height={0.18}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
        {/* Heavy vertical pedestal column up to arm1Z */}
        <mesh position={[0, 0, 0.68]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.15, 0.19, 0.96, 28]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.castIron,
              roughness: 0.62,
              metalness: 0.42,
              selected: selectedPartId === 'base',
              opacity,
            })}
          />
        </mesh>
        <BearingCollar
          position={[0, 0, arm1Z - 0.08]}
          outerRadius={0.17}
          thickness={0.055}
          accentColor={JOINT_COLORS[0].hex}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
        {/* Umbilical mast top */}
        <mesh position={[0, 0, arm1Z + 0.18]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.04, 0.05, 0.24, 16]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.darkFrame,
              roughness: 0.5,
              metalness: 0.55,
              selected: selectedPartId === 'base',
              opacity,
            })}
          />
        </mesh>
      </RobotPart>

      {/* J1: Shoulder Swivel Arm (L1 = 1.00 m) */}
      <group rotation={[0, 0, t1Rad]}>
        <RobotPart
          partId="arm1"
          selectedPartId={selectedPartId}
          onSelectPart={onSelectPart}
          position={[0, 0, arm1Z]}
        >
          {/* Shoulder hub */}
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.14, 0.14, 0.12, 24]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.darkFrame,
                roughness: 0.45,
                metalness: 0.6,
                selected: selectedPartId === 'arm1',
                opacity,
              })}
            />
          </mesh>
          {/* Horizontal Arm 1 beam */}
          <mesh position={[L1 / 2, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[L1, 0.18, 0.1]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.steel,
                roughness: 0.3,
                metalness: 0.75,
                selected: selectedPartId === 'arm1',
                opacity,
              })}
            />
          </mesh>
          {/* J1 Azure identification band */}
          <mesh position={[L1 / 2, 0, 0.056]}>
            <boxGeometry args={[L1 - 0.16, 0.04, 0.012]} />
            <meshStandardMaterial
              {...pbrProps({
                color: JOINT_COLORS[0].hex,
                roughness: 0.35,
                metalness: 0.3,
                selected: selectedPartId === 'arm1',
                opacity,
              })}
            />
          </mesh>
          {/* Elbow boss */}
          <mesh position={[L1, 0, -0.02]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.12, 0.12, 0.14, 24]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.darkFrame,
                roughness: 0.45,
                metalness: 0.6,
                selected: selectedPartId === 'arm1',
                opacity,
              })}
            />
          </mesh>
          <BearingCollar
            position={[L1, 0, -0.08]}
            outerRadius={0.125}
            thickness={0.04}
            accentColor={JOINT_COLORS[1].hex}
            selected={selectedPartId === 'arm1'}
            opacity={opacity}
          />
          {/* J2 elbow drive motor sitting atop elbow */}
          <ServoMotor
            position={[L1, 0, 0.1]}
            radius={0.05}
            length={0.13}
            accentColor={JOINT_COLORS[1].hex}
            selected={selectedPartId === 'arm1'}
            opacity={opacity}
          />
        </RobotPart>

        {/* J2: Outer Elbow Arm (L2 = 0.75 m) */}
        <group position={[L1, 0, arm2Z]} rotation={[0, 0, t2Rad]}>
          <RobotPart partId="arm2" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.11, 0.11, 0.1, 24]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.castIron,
                  roughness: 0.5,
                  metalness: 0.5,
                  selected: selectedPartId === 'arm2',
                  opacity,
                })}
              />
            </mesh>
            <mesh position={[L2 / 2, 0, 0]} castShadow receiveShadow>
              <boxGeometry args={[L2, 0.14, 0.085]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.steel,
                  roughness: 0.28,
                  metalness: 0.78,
                  selected: selectedPartId === 'arm2',
                  opacity,
                })}
              />
            </mesh>
            {/* J2 Amber accent band */}
            <mesh position={[L2 / 2, 0, 0.048]}>
              <boxGeometry args={[L2 - 0.14, 0.036, 0.012]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: JOINT_COLORS[1].hex,
                  roughness: 0.35,
                  metalness: 0.3,
                  selected: selectedPartId === 'arm2',
                  opacity,
                })}
              />
            </mesh>
            {/* Quill guide housing at wrist XY */}
            <mesh position={[L2, 0, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.085, 0.085, 0.14, 20]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.darkFrame,
                  roughness: 0.45,
                  metalness: 0.6,
                  selected: selectedPartId === 'arm2',
                  opacity,
                })}
              />
            </mesh>
            {/* J3 quill servo motor */}
            <ServoMotor
              position={[L2 - 0.11, 0.08, 0.09]}
              radius={0.038}
              length={0.11}
              accentColor={JOINT_COLORS[2].hex}
              selected={selectedPartId === 'arm2'}
              opacity={opacity}
            />
          </RobotPart>

          {/* Umbilical cable loop from pedestal mast to Arm 2 */}
          <CableTube
            points={[
              [0, 0, 0.2],
              [L2 * 0.4, 0.14, 0.28],
              [L2 - 0.06, 0.04, 0.08],
            ]}
            radius={0.013}
            opacity={opacity}
          />
        </group>
      </group>

      {/* J3: Vertical Ball-Screw Spline Quill & Wrist Gripper */}
      <RobotPart
        partId="quill"
        selectedPartId={selectedPartId}
        onSelectPart={onSelectPart}
        position={[wrist.x, wrist.y, wrist.z]}
      >
        <mesh
          position={[0, 0, quillLength / 2]}
          rotation={[Math.PI / 2, 0, 0]}
          castShadow
          receiveShadow
        >
          <cylinderGeometry args={[0.028, 0.028, quillLength, 20]} />
          <meshStandardMaterial
            {...pbrProps({
              color: MACHINE_PALETTE.steel,
              roughness: 0.18,
              metalness: 0.92,
              selected: selectedPartId === 'quill',
              opacity,
            })}
          />
        </mesh>
        {/* J3 Emerald spline collar */}
        <mesh position={[0, 0, 0.06]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.036, 0.036, 0.06, 20]} />
          <meshStandardMaterial
            {...pbrProps({
              color: JOINT_COLORS[2].hex,
              roughness: 0.35,
              metalness: 0.3,
              selected: selectedPartId === 'quill',
              opacity,
            })}
          />
        </mesh>
      </RobotPart>

      <RobotPart
        partId="gripper"
        selectedPartId={selectedPartId}
        onSelectPart={onSelectPart}
        position={[wrist.x, wrist.y, wrist.z]}
      >
        <TwoFingerGripper
          gripOpen={gripOpen}
          selected={selectedPartId === 'gripper'}
          opacity={opacity}
        />
      </RobotPart>
    </group>
  );
}
