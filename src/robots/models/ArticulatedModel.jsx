import { JOINT_COLORS, MACHINE_PALETTE } from '../../constants/jointColors.js';
import { fk, L1, L2, SHOULDER_HEIGHT } from '../../kinematics/articulated.js';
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

export default function ArticulatedModel({
  q,
  selectedPartId,
  onSelectPart,
  opacity = 1,
  gripOpen = 0.032,
}) {
  const [t1Deg, t2Deg, t3Deg] = q;
  const t1Rad = degToRad(t1Deg);
  const t2Rad = degToRad(t2Deg);
  const t3Rad = degToRad(t3Deg);
  const { position: wrist } = fk(q);

  return (
    <group>
      {/* Fixed Bolted Pedestal Base */}
      <RobotPart partId="base" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
        <BoltedBase
          radius={0.34}
          height={0.22}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
        <BearingCollar
          position={[0, 0, 0.27]}
          outerRadius={0.22}
          thickness={0.055}
          accentColor={JOINT_COLORS[0].hex}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
      </RobotPart>

      {/* J1: Rotating Waist Turret */}
      <group rotation={[0, 0, t1Rad]}>
        <RobotPart partId="waist" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
          {/* Waist turret casting */}
          <mesh position={[0, 0, 0.36]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.2, 0.22, 0.14, 28]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.darkFrame,
                roughness: 0.5,
                metalness: 0.55,
                selected: selectedPartId === 'waist',
                opacity,
              })}
            />
          </mesh>
          {/* Twin shoulder clevis uprights rising to z = h = 0.80 m */}
          {[-0.13, 0.13].map((yy, idx) => (
            <mesh key={idx} position={[0, yy, 0.6]} castShadow receiveShadow>
              <boxGeometry args={[0.22, 0.065, 0.44]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.castIron,
                  roughness: 0.55,
                  metalness: 0.45,
                  selected: selectedPartId === 'waist',
                  opacity,
                })}
              />
            </mesh>
          ))}
          {/* J1 waist motor */}
          <ServoMotor
            position={[-0.2, 0, 0.38]}
            radius={0.052}
            length={0.14}
            accentColor={JOINT_COLORS[0].hex}
            selected={selectedPartId === 'waist'}
            opacity={opacity}
          />
          {/* J2 shoulder servo motor */}
          <ServoMotor
            position={[0, 0.23, SHOULDER_HEIGHT]}
            rotation={[Math.PI / 2, 0, 0]}
            radius={0.056}
            length={0.14}
            accentColor={JOINT_COLORS[1].hex}
            selected={selectedPartId === 'waist'}
            opacity={opacity}
          />
        </RobotPart>

        {/* J2: Upper Arm (L1 = 1.00 m) pitching around shoulder at z = h = 0.80 m */}
        <group position={[0, 0, SHOULDER_HEIGHT]} rotation={[0, -t2Rad, 0]}>
          <RobotPart partId="upperArm" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
            <BearingCollar
              position={[0, 0, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              outerRadius={0.115}
              thickness={0.31}
              accentColor={JOINT_COLORS[1].hex}
              selected={selectedPartId === 'upperArm'}
              opacity={opacity}
            />
            {/* Twin upper arm side spars */}
            {[-0.07, 0.07].map((yy, idx) => (
              <mesh key={idx} position={[L1 / 2, yy, 0]} castShadow receiveShadow>
                <boxGeometry args={[L1, 0.036, 0.13]} />
                <meshStandardMaterial
                  {...pbrProps({
                    color: MACHINE_PALETTE.steel,
                    roughness: 0.32,
                    metalness: 0.78,
                    selected: selectedPartId === 'upperArm',
                    opacity,
                  })}
                />
              </mesh>
            ))}
            {/* Internal stiffening web */}
            <mesh position={[L1 / 2, 0, 0]} castShadow>
              <boxGeometry args={[L1 - 0.16, 0.09, 0.07]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.darkFrame,
                  roughness: 0.55,
                  metalness: 0.5,
                  selected: selectedPartId === 'upperArm',
                  opacity,
                })}
              />
            </mesh>
            {/* J2 accent stripe */}
            <mesh position={[L1 / 2, 0.092, 0]}>
              <boxGeometry args={[L1 - 0.24, 0.01, 0.03]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: JOINT_COLORS[1].hex,
                  roughness: 0.35,
                  metalness: 0.3,
                  selected: selectedPartId === 'upperArm',
                  opacity,
                })}
              />
            </mesh>
            {/* J3 elbow motor mounted near shoulder side for balance */}
            <ServoMotor
              position={[L1, -0.17, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              radius={0.048}
              length={0.13}
              accentColor={JOINT_COLORS[2].hex}
              selected={selectedPartId === 'upperArm'}
              opacity={opacity}
            />
            <CableTube
              points={[
                [-0.06, -0.1, 0.04],
                [L1 * 0.5, -0.12, 0.11],
                [L1 - 0.04, -0.09, 0.04],
              ]}
              opacity={opacity}
            />
          </RobotPart>

          {/* J3: Forearm (L2 = 0.85 m) pitching relative to upper arm */}
          <group position={[L1, 0, 0]} rotation={[0, -t3Rad, 0]}>
            <RobotPart partId="forearm" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
              <BearingCollar
                position={[0, 0, 0]}
                rotation={[Math.PI / 2, 0, 0]}
                outerRadius={0.09}
                thickness={0.22}
                accentColor={JOINT_COLORS[2].hex}
                selected={selectedPartId === 'forearm'}
                opacity={opacity}
              />
              {/* Forearm tube body */}
              <mesh
                position={[L2 / 2, 0, 0]}
                rotation={[0, 0, -Math.PI / 2]}
                castShadow
                receiveShadow
              >
                <cylinderGeometry args={[0.048, 0.062, L2, 20]} />
                <meshStandardMaterial
                  {...pbrProps({
                    color: MACHINE_PALETTE.castIron,
                    roughness: 0.45,
                    metalness: 0.6,
                    selected: selectedPartId === 'forearm',
                    opacity,
                  })}
                />
              </mesh>
              {/* J3 emerald forearm collar */}
              <mesh position={[L2 * 0.38, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
                <cylinderGeometry args={[0.058, 0.058, 0.1, 20]} />
                <meshStandardMaterial
                  {...pbrProps({
                    color: JOINT_COLORS[2].hex,
                    roughness: 0.35,
                    metalness: 0.3,
                    selected: selectedPartId === 'forearm',
                    opacity,
                  })}
                />
              </mesh>
              <CableTube
                points={[
                  [0.05, 0.07, 0.04],
                  [L2 * 0.5, 0.08, 0.08],
                  [L2 - 0.05, 0.05, 0.02],
                ]}
                radius={0.01}
                opacity={opacity}
              />
            </RobotPart>
          </group>
        </group>

        {/* Waist-to-shoulder dress pack cable */}
        <CableTube
          points={[
            [-0.15, -0.14, 0.32],
            [-0.24, -0.16, 0.56],
            [-0.08, -0.12, SHOULDER_HEIGHT + 0.04],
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
