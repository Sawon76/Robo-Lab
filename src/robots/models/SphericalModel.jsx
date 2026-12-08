import { JOINT_COLORS, MACHINE_PALETTE } from '../../constants/jointColors.js';
import { fk, SHOULDER_HEIGHT } from '../../kinematics/spherical.js';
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

export default function SphericalModel({
  q,
  selectedPartId,
  onSelectPart,
  opacity = 1,
  gripOpen = 0.032,
}) {
  const [thetaDeg, phiDeg, r] = q;
  const thetaRad = degToRad(thetaDeg);
  const phiRad = degToRad(phiDeg);
  const { position: wrist } = fk(q);
  const boomLength = 1.85;

  return (
    <group>
      {/* Fixed Bolted Pedestal */}
      <RobotPart partId="base" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
        <BoltedBase
          radius={0.34}
          height={0.18}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
        <BearingCollar
          position={[0, 0, 0.23]}
          outerRadius={0.22}
          thickness={0.055}
          accentColor={JOINT_COLORS[0].hex}
          selected={selectedPartId === 'base'}
          opacity={opacity}
        />
      </RobotPart>

      {/* J1: Rotating Waist Yoke */}
      <group rotation={[0, 0, thetaRad]}>
        <RobotPart partId="turret" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
          {/* Turntable drum */}
          <mesh position={[0, 0, 0.29]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.2, 0.22, 0.08, 28]} />
            <meshStandardMaterial
              {...pbrProps({
                color: MACHINE_PALETTE.darkFrame,
                roughness: 0.5,
                metalness: 0.55,
                selected: selectedPartId === 'turret',
                opacity,
              })}
            />
          </mesh>

          {/* Twin yoke uprights rising to shoulder height h = 0.90 m */}
          {[-0.16, 0.16].map((yy, idx) => (
            <mesh key={idx} position={[0, yy, 0.6]} castShadow receiveShadow>
              <boxGeometry args={[0.2, 0.06, 0.64]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.castIron,
                  roughness: 0.58,
                  metalness: 0.45,
                  selected: selectedPartId === 'turret',
                  opacity,
                })}
              />
            </mesh>
          ))}

          {/* Waist drive servo motor */}
          <ServoMotor
            position={[-0.2, 0, 0.36]}
            radius={0.05}
            length={0.14}
            accentColor={JOINT_COLORS[0].hex}
            selected={selectedPartId === 'turret'}
            opacity={opacity}
          />
        </RobotPart>

        {/* J2: Tilting Shoulder Cradle at z = h = 0.90 m (negative Y rotation pitches +X toward +Z) */}
        <group position={[0, 0, SHOULDER_HEIGHT]} rotation={[0, -phiRad, 0]}>
          <RobotPart partId="shoulder" selectedPartId={selectedPartId} onSelectPart={onSelectPart}>
            {/* Shoulder trunnion bearings */}
            <BearingCollar
              position={[0, 0, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              outerRadius={0.125}
              thickness={0.39}
              accentColor={JOINT_COLORS[1].hex}
              selected={selectedPartId === 'shoulder'}
              opacity={opacity}
            />
            {/* Elevation drive motor */}
            <ServoMotor
              position={[0, 0.27, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              radius={0.052}
              length={0.14}
              accentColor={JOINT_COLORS[1].hex}
              selected={selectedPartId === 'shoulder'}
              opacity={opacity}
            />
            {/* Guide barrel housing */}
            <mesh position={[0.1, 0, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.72, 0.19, 0.19]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.darkFrame,
                  roughness: 0.48,
                  metalness: 0.55,
                  selected: selectedPartId === 'shoulder',
                  opacity,
                })}
              />
            </mesh>
            {/* J3 boom drive motor */}
            <ServoMotor
              position={[-0.12, -0.14, 0.08]}
              rotation={[0, Math.PI / 2, 0]}
              radius={0.044}
              length={0.13}
              accentColor={JOINT_COLORS[2].hex}
              selected={selectedPartId === 'shoulder'}
              opacity={opacity}
            />
          </RobotPart>

          {/* J3: Telescoping Boom extending to radius r */}
          <RobotPart
            partId="boom"
            selectedPartId={selectedPartId}
            onSelectPart={onSelectPart}
            position={[r - boomLength / 2, 0, 0]}
          >
            {/* Precision telescoping chrome cylinder */}
            <mesh rotation={[0, 0, -Math.PI / 2]} castShadow receiveShadow>
              <cylinderGeometry args={[0.045, 0.045, boomLength, 20]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.steel,
                  roughness: 0.22,
                  metalness: 0.88,
                  selected: selectedPartId === 'boom',
                  opacity,
                })}
              />
            </mesh>
            {/* J3 Emerald linear guide strip */}
            <mesh position={[0, 0, 0.05]}>
              <boxGeometry args={[boomLength - 0.12, 0.028, 0.012]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: JOINT_COLORS[2].hex,
                  roughness: 0.35,
                  metalness: 0.3,
                  selected: selectedPartId === 'boom',
                  opacity,
                })}
              />
            </mesh>
            {/* Rear boom end cap */}
            <mesh position={[-boomLength / 2 - 0.03, 0, 0]} castShadow>
              <boxGeometry args={[0.07, 0.11, 0.11]} />
              <meshStandardMaterial
                {...pbrProps({
                  color: MACHINE_PALETTE.castIron,
                  roughness: 0.6,
                  metalness: 0.45,
                  selected: selectedPartId === 'boom',
                  opacity,
                })}
              />
            </mesh>
          </RobotPart>
        </group>

        {/* Dress-pack cable from turret base up to shoulder cradle */}
        <CableTube
          points={[
            [-0.14, -0.14, 0.32],
            [-0.24, -0.18, 0.62],
            [-0.08, -0.15, SHOULDER_HEIGHT + 0.05],
          ]}
          opacity={opacity}
        />
      </group>

      {/* Self-leveling vertical gripper at exact FK wrist position */}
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
