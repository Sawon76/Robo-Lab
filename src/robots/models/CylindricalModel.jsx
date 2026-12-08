import { JOINT_COLORS, MACHINE_PALETTE } from '../../constants/jointColors.js';
import { fk } from '../../kinematics/cylindrical.js';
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

export default function CylindricalModel({
  q,
  selectedPartId,
  onSelectPart,
  opacity = 1,
  gripOpen = 0.032,
}) {
  const [thetaDeg, z, r] = q;
  const thetaRad = degToRad(thetaDeg);
  // Keep fk referenced so kinematics stays single-source-of-truth
  const { position: wrist } = fk(q);
  const boomLength = 1.76;

  return (
    <group>
      {/* Fixed Bolted Pedestal */}
      <RobotPart partId="base" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
        <BoltedBase
          radius={0.32}
          height={0.16}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
        <BearingCollar
          position={[0, 0, 0.21]}
          outerRadius={0.21}
          thickness={0.055}
          accentColor={JOINT_COLORS[0].hex}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
        <ServoMotor
          position={[0.24, 0, 0.14]}
          rotation={[0, 0, 0]}
          radius={0.052}
          length={0.14}
          accentColor={JOINT_COLORS[0].hex}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
      </RobotPart>

      {/* J1: Rotating Twin-Rail Column */}
      <group rotation={[0, 0, thetaRad]}>
        <RobotPart partId="column" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
          {/* Turntable plate */}
          <mesh position={[0, 0, 0.26]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.19, 0.19, 0.05, 28]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.darkFrame,
                roughness: 0.5,
                metalness: 0.55,
                selected: selectedPartId === 'column',
                opacity,
              })}
            />
          </mesh>

          {/* Twin chrome vertical guide shafts */}
          {[-0.085, 0.085].map((sy, idx) => (
            <mesh
              key={idx}
              position={[0, sy, 1.03]}
              rotation={[Math.PI / 2, 0, 0]}
              castShadow
            >
              <cylinderGeometry args={[0.028, 0.028, 1.5, 16]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.steel,
                  roughness: 0.18,
                  metalness: 0.92,
                  selected: selectedPartId === 'column',
                  opacity,
                })}
              />
            </mesh>
          ))}

          {/* Central vertical leadscrew */}
          <mesh position={[0, 0, 1.03]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.018, 0.018, 1.5, 14]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.brushedSteel,
                roughness: 0.35,
                metalness: 0.8,
                selected: selectedPartId === 'column',
                opacity,
              })}
            />
          </mesh>

          {/* Top crown & J2 drive motor */}
          <mesh position={[0, 0, 1.8]} castShadow receiveShadow>
            <boxGeometry args={[0.18, 0.26, 0.06]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.castIron,
                roughness: 0.6,
                metalness: 0.45,
                selected: selectedPartId === 'column',
                opacity,
              })}
            />
          </mesh>
          <ServoMotor
            position={[0, 0, 1.9]}
            radius={0.048}
            length={0.14}
            accentColor={JOINT_COLORS[1].hex}
            selected={selectedPartId === 'column'}
            opacity={opacity}
          />
        </RobotPart>

        {/* J2: Vertical Lift Carriage */}
        <RobotPart
          partId="carriage"
          selectedPartId={selectedPartId}
          onSelectPart={onSelectPart}
          position={[0, 0, z]}
        >
          <mesh castShadow receiveShadow>
            <boxGeometry args={[0.24, 0.26, 0.18]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.castIron,
                roughness: 0.5,
                metalness: 0.5,
                selected: selectedPartId === 'carriage',
                opacity,
              })}
            />
          </mesh>
          {/* J2 Amber carriage collar */}
          <mesh position={[0, 0, 0]} castShadow>
            <boxGeometry args={[0.25, 0.27, 0.045]} />
            <meshStandardMaterial
              {...pbrProps({
                color: JOINT_COLORS[1].hex,
                roughness: 0.35,
                metalness: 0.3,
                selected: selectedPartId === 'carriage',
                opacity,
              })}
            />
          </mesh>
          {/* J3 radial drive motor mounted on carriage */}
          <ServoMotor
            position={[-0.14, 0.13, 0]}
            rotation={[0, Math.PI / 2, 0]}
            radius={0.042}
            length={0.12}
            accentColor={JOINT_COLORS[2].hex}
            selected={selectedPartId === 'carriage'}
            opacity={opacity}
          />
        </RobotPart>

        {/* J3: Radial Telescoping Boom */}
        <RobotPart
          partId="arm"
          selectedPartId={selectedPartId}
          onSelectPart={onSelectPart}
          position={[r - boomLength / 2, 0, z]}
        >
          {/* Main radial beam */}
          <mesh castShadow receiveShadow>
            <boxGeometry args={[boomLength, 0.095, 0.095]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.steel,
                roughness: 0.25,
                metalness: 0.85,
                selected: selectedPartId === 'arm',
                opacity,
              })}
            />
          </mesh>
          {/* J3 Emerald radial slide indicator */}
          <mesh position={[0, 0, 0.054]}>
            <boxGeometry args={[boomLength - 0.1, 0.036, 0.012]} />
            <meshStandardMaterial
              {...pbrProps({
                color: JOINT_COLORS[2].hex,
                roughness: 0.35,
                metalness: 0.3,
                selected: selectedPartId === 'arm',
                opacity,
              })}
            />
          </mesh>
          {/* Rear counterbalance cap */}
          <mesh position={[-boomLength / 2 - 0.04, 0, 0]} castShadow>
            <boxGeometry args={[0.08, 0.13, 0.13]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.darkFrame,
                roughness: 0.55,
                metalness: 0.5,
                selected: selectedPartId === 'arm',
                opacity,
              })}
            />
          </mesh>
        </RobotPart>

        {/* Cable loop from column base to vertical lift carriage */}
        <CableTube
          points={[
            [-0.12, -0.1, 0.28],
            [-0.26, -0.14, Math.max(0.32, z * 0.5)],
            [-0.12, -0.12, z],
          ]}
          opacity={opacity}
        />
      </group>

      {/* Vertical Two-Finger Gripper at exact FK wrist position */}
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
