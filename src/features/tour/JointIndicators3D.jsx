import { useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { getKinematics } from '../../kinematics/index.js';
import { mat4GetAxes } from '../../kinematics/math.js';
import { JOINT_COLORS } from '../../constants/jointColors.js';
import { SceneLabel3D } from '../../components/three/SceneOverlayContext.jsx';

/**
 * Returns staggered 3D robotics-space anchor positions for the named parts of each robot
 * so labels stay cleanly separated and legible when zoomed in.
 */
export function getPartLabelAnchors(robotId, q) {
  const kin = getKinematics(robotId);
  const fkOut = kin.fk(q);
  const lp = fkOut.linkPositions;

  switch (robotId) {
    case 'cartesian':
      return [
        { id: 'base', label: 'Gantry Frame', pos: [-1.24, -1.04, 1.05] },
        { id: 'xCarriage', label: 'J1 · X Bridge', pos: [lp.wrist.x - 0.15, -0.88, 2.05] },
        { id: 'yCarriage', label: 'J2 · Y Carriage', pos: [lp.wrist.x + 0.18, lp.wrist.y + 0.35, 2.15] },
        { id: 'zQuill', label: 'J3 · Z Ram', pos: [lp.wrist.x + 0.25, lp.wrist.y, 1.25] },
        { id: 'gripper', label: 'Gripper (Wrist)', pos: [lp.wrist.x, lp.wrist.y - 0.22, lp.wrist.z - 0.18] },
      ];
    case 'cylindrical':
      return [
        { id: 'base', label: 'Bolted Base', pos: [-0.35, -0.2, 0.1] },
        { id: 'column', label: 'J1 · Rotating Column', pos: [0, 0.22, 1.78] },
        { id: 'carriage', label: 'J2 · Lift Carriage', pos: [-0.28, 0.15, lp.wrist.z + 0.28] },
        { id: 'arm', label: 'J3 · Radial Boom', pos: [lp.wrist.x * 0.65, lp.wrist.y * 0.65 - 0.22, lp.wrist.z + 0.14] },
        { id: 'gripper', label: 'Gripper (Wrist)', pos: [lp.wrist.x + 0.18, lp.wrist.y, lp.wrist.z - 0.18] },
      ];
    case 'spherical':
      return [
        { id: 'base', label: 'Pedestal Base', pos: [-0.36, -0.2, 0.1] },
        { id: 'turret', label: 'J1 · Waist Yoke', pos: [-0.26, 0.2, 0.52] },
        { id: 'shoulder', label: 'J2 · Shoulder Cradle', pos: [0, -0.3, 1.1] },
        { id: 'boom', label: 'J3 · Telescoping Boom', pos: [lp.wrist.x * 0.6, lp.wrist.y * 0.6 + 0.22, (0.9 + lp.wrist.z) * 0.5 + 0.16] },
        { id: 'gripper', label: 'Gripper (Wrist)', pos: [lp.wrist.x + 0.18, lp.wrist.y, lp.wrist.z - 0.18] },
      ];
    case 'articulated':
      return [
        { id: 'base', label: 'Pedestal Base', pos: [-0.36, -0.2, 0.1] },
        { id: 'waist', label: 'J1 · Waist Turret', pos: [-0.28, 0.2, 0.48] },
        { id: 'upperArm', label: 'J2 · Upper Arm (L₁)', pos: [lp.elbow.x * 0.55 - 0.18, lp.elbow.y * 0.55 + 0.22, (0.8 + lp.elbow.z) * 0.5 + 0.22] },
        { id: 'forearm', label: 'J3 · Forearm (L₂)', pos: [(lp.elbow.x + lp.wrist.x) * 0.5 + 0.2, (lp.elbow.y + lp.wrist.y) * 0.5 - 0.18, (lp.elbow.z + lp.wrist.z) * 0.5 + 0.14] },
        { id: 'gripper', label: 'Gripper (Wrist)', pos: [lp.wrist.x + 0.18, lp.wrist.y, lp.wrist.z - 0.2] },
      ];
    case 'scara':
      return [
        { id: 'base', label: 'Pedestal Mast', pos: [-0.34, -0.22, 0.52] },
        { id: 'arm1', label: 'J1 · Inner Arm (L₁)', pos: [lp.elbow.x * 0.45 - 0.18, lp.elbow.y * 0.45 + 0.25, 1.44] },
        { id: 'arm2', label: 'J2 · Outer Arm (L₂)', pos: [(lp.elbow.x + lp.wrist.x) * 0.5 + 0.22, (lp.elbow.y + lp.wrist.y) * 0.5 - 0.2, 1.28] },
        { id: 'quill', label: 'J3 · Ball-Screw Quill', pos: [lp.wrist.x + 0.24, lp.wrist.y + 0.12, (lp.wrist.z + 1.12) * 0.5] },
        { id: 'gripper', label: 'Gripper (Wrist)', pos: [lp.wrist.x + 0.16, lp.wrist.y - 0.18, lp.wrist.z - 0.2] },
      ];
    default:
      return [];
  }
}

/**
 * Computes the physical joint pivot origin, motion axis unit vector, and perpendicular reference
 * vectors in world robotics space using the robot's Standard DH frames.
 */
function getJointAxisGeometry(robotId, q, jointIndex) {
  const kin = getKinematics(robotId);
  const fkOut = kin.fk(q);
  const frameAxes = mat4GetAxes(fkOut.frames[jointIndex]);
  const lp = fkOut.linkPositions;

  let origin = new THREE.Vector3(frameAxes.origin.x, frameAxes.origin.y, frameAxes.origin.z);
  const axis = new THREE.Vector3(frameAxes.zAxis.x, frameAxes.zAxis.y, frameAxes.zAxis.z).normalize();
  const refX = new THREE.Vector3(frameAxes.xAxis.x, frameAxes.xAxis.y, frameAxes.xAxis.z).normalize();
  const refY = new THREE.Vector3(frameAxes.yAxis.x, frameAxes.yAxis.y, frameAxes.yAxis.z).normalize();

  if (robotId === 'cartesian') {
    if (jointIndex === 0) origin.set(0, -1.04, 1.98);
    if (jointIndex === 1) origin.set(lp.wrist.x, 0, 1.98);
    if (jointIndex === 2) origin.set(lp.wrist.x, lp.wrist.y, 0.25);
  } else if (robotId === 'cylindrical') {
    if (jointIndex === 0) origin.set(0, 0, 0.25);
    if (jointIndex === 1) origin.set(0, 0, 0.3);
    if (jointIndex === 2) origin.set(0, 0, lp.wrist.z);
  } else if (robotId === 'spherical') {
    if (jointIndex === 0) origin.set(0, 0, 0.25);
    if (jointIndex === 1) origin.set(0, 0, 0.9);
    if (jointIndex === 2) origin.set(0, 0, 0.9);
  } else if (robotId === 'articulated') {
    if (jointIndex === 0) origin.set(0, 0, 0.28);
    if (jointIndex === 1) origin.set(0, 0, 0.8);
    if (jointIndex === 2) origin.set(lp.elbow.x, lp.elbow.y, lp.elbow.z);
  } else if (robotId === 'scara') {
    if (jointIndex === 0) origin.set(0, 0, 1.24);
    if (jointIndex === 1) origin.set(lp.elbow.x, lp.elbow.y, 1.12);
    if (jointIndex === 2) origin.set(lp.wrist.x, lp.wrist.y, 0.2);
  }

  return { origin, axis, refX, refY };
}

/**
 * Renders live 3D visual motion indicators for the active joint during the guided tour:
 *   - Revolute (R): rotation axis dashed line + swept arc + live angle readout
 *   - Prismatic (P): slide axis dashed line + dimension arrow + live distance readout
 */
export function JointMotionIndicator3D({ robotId, q, activeJointIndex }) {
  const kin = getKinematics(robotId);
  const joints = kin.KINEMATICS_META.joints;

  const indicatorData = useMemo(() => {
    if (activeJointIndex === null || activeJointIndex === undefined) return null;
    const joint = joints[activeJointIndex];
    const color = JOINT_COLORS[activeJointIndex].hex;
    const val = q[activeJointIndex];
    const { origin, axis, refX, refY } = getJointAxisGeometry(robotId, q, activeJointIndex);

    if (joint.type === 'R') {
      const axisStart = origin.clone().addScaledVector(axis, -0.35);
      const axisEnd = origin.clone().addScaledVector(axis, 0.35);

      const radius = 0.28;
      const startDeg = 0;
      const endDeg = val;
      const steps = 28;
      const arcPts = [];

      let zeroDir = new THREE.Vector3(1, 0, 0);
      if (activeJointIndex === 0) {
        zeroDir.set(1, 0, 0);
      } else if (robotId === 'spherical' && activeJointIndex === 1) {
        const th = (q[0] * Math.PI) / 180;
        zeroDir.set(Math.cos(th), Math.sin(th), 0);
      } else if (robotId === 'articulated' && activeJointIndex === 1) {
        const th = (q[0] * Math.PI) / 180;
        zeroDir.set(Math.cos(th), Math.sin(th), 0);
      } else if (robotId === 'articulated' && activeJointIndex === 2) {
        const t1 = (q[0] * Math.PI) / 180;
        const t2 = (q[1] * Math.PI) / 180;
        zeroDir.set(Math.cos(t2) * Math.cos(t1), Math.cos(t2) * Math.sin(t1), Math.sin(t2));
      } else if (robotId === 'scara' && activeJointIndex === 1) {
        const t1 = (q[0] * Math.PI) / 180;
        zeroDir.set(Math.cos(t1), Math.sin(t1), 0);
      }

      const tangentDir = new THREE.Vector3().crossVectors(axis, zeroDir);
      if (tangentDir.lengthSq() < 1e-6) {
        tangentDir.copy(refY);
      } else {
        tangentDir.normalize();
      }
      const orthoZero = new THREE.Vector3().crossVectors(tangentDir, axis).normalize();

      for (let i = 0; i <= steps; i++) {
        const deg = startDeg + (i / steps) * (endDeg - startDeg);
        const rad = (deg * Math.PI) / 180;
        const pt = origin
          .clone()
          .addScaledVector(orthoZero, Math.cos(rad) * radius)
          .addScaledVector(tangentDir, Math.sin(rad) * radius);
        arcPts.push([pt.x, pt.y, pt.z]);
      }

      const tipPt = arcPts[arcPts.length - 1];
      const zeroPt = origin.clone().addScaledVector(orthoZero, radius);

      return {
        type: 'R',
        color,
        label: `J${activeJointIndex + 1} ${joint.symbol} = ${val.toFixed(1)}°`,
        axisPts: [
          [axisStart.x, axisStart.y, axisStart.z],
          [axisEnd.x, axisEnd.y, axisEnd.z],
        ],
        arcPts,
        zeroLine: [
          [origin.x, origin.y, origin.z],
          [zeroPt.x, zeroPt.y, zeroPt.z],
        ],
        tipPt,
        badgePos: tipPt,
      };
    }

    const offsetDir = refX.lengthSq() > 0.1 ? refX.clone().multiplyScalar(0.14) : new THREE.Vector3(0.14, 0, 0);
    if (robotId === 'cartesian' && activeJointIndex === 0) offsetDir.set(0, -0.14, 0.14);
    if (robotId === 'cartesian' && activeJointIndex === 1) offsetDir.set(0.14, 0, 0.14);
    if (robotId === 'cartesian' && activeJointIndex === 2) offsetDir.set(0.16, 0, 0);
    if (robotId === 'cylindrical' && activeJointIndex === 1) offsetDir.set(0.24, 0, 0);
    if (robotId === 'cylindrical' && activeJointIndex === 2) offsetDir.set(0, 0, 0.16);
    if (robotId === 'spherical' && activeJointIndex === 2) offsetDir.set(0, 0, 0.16);
    if (robotId === 'scara' && activeJointIndex === 2) offsetDir.set(0.16, 0, 0);

    let startDist = 0;
    let currentDist = val - joint.min;
    let totalRange = joint.max - joint.min;

    if (robotId === 'cartesian') {
      if (activeJointIndex === 0 || activeJointIndex === 1) {
        startDist = joint.min;
        currentDist = val;
        totalRange = joint.max;
      }
    } else if (
      (robotId === 'cylindrical' && activeJointIndex === 2) ||
      (robotId === 'spherical' && activeJointIndex === 2)
    ) {
      startDist = joint.min;
      currentDist = val;
      totalRange = joint.max;
    }

    const basePt = origin.clone().add(offsetDir);
    const pMin = basePt.clone().addScaledVector(axis, startDist);
    const pCur = basePt.clone().addScaledVector(axis, currentDist);
    const pMax = basePt.clone().addScaledVector(axis, totalRange);
    const midPt = pMin.clone().lerp(pCur, 0.5);

    return {
      type: 'P',
      color,
      label: `J${activeJointIndex + 1} ${joint.symbol} = ${val.toFixed(3)} m`,
      fullAxisPts: [
        [pMin.x, pMin.y, pMin.z],
        [pMax.x, pMax.y, pMax.z],
      ],
      dimPts: [
        [pMin.x, pMin.y, pMin.z],
        [pCur.x, pCur.y, pCur.z],
      ],
      tipPt: [pCur.x, pCur.y, pCur.z],
      badgePos: [midPt.x, midPt.y, midPt.z],
    };
  }, [robotId, q, activeJointIndex, joints]);

  if (!indicatorData) return null;

  if (indicatorData.type === 'R') {
    return (
      <group>
        <Line
          points={indicatorData.axisPts}
          color={indicatorData.color}
          lineWidth={2.5}
          dashed
          dashSize={0.05}
          gapSize={0.03}
        />
        <Line points={indicatorData.zeroLine} color={indicatorData.color} lineWidth={1.5} />
        {indicatorData.arcPts.length > 1 && (
          <Line points={indicatorData.arcPts} color={indicatorData.color} lineWidth={3.5} />
        )}
        <mesh position={indicatorData.tipPt}>
          <sphereGeometry args={[0.028, 12, 12]} />
          <meshBasicMaterial color={indicatorData.color} />
        </mesh>
        <SceneLabel3D position={indicatorData.badgePos}>
          <div
            className="pointer-events-none whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold text-white shadow"
            style={{ backgroundColor: indicatorData.color }}
          >
            {indicatorData.label}
          </div>
        </SceneLabel3D>
      </group>
    );
  }

  return (
    <group>
      <Line
        points={indicatorData.fullAxisPts}
        color={indicatorData.color}
        lineWidth={1.5}
        dashed
        dashSize={0.05}
        gapSize={0.04}
      />
      <Line points={indicatorData.dimPts} color={indicatorData.color} lineWidth={4} />
      <mesh position={indicatorData.tipPt}>
        <sphereGeometry args={[0.026, 12, 12]} />
        <meshBasicMaterial color={indicatorData.color} />
      </mesh>
      <SceneLabel3D position={indicatorData.badgePos}>
        <div
          className="pointer-events-none whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold text-white shadow"
          style={{ backgroundColor: indicatorData.color }}
        >
          {indicatorData.label}
        </div>
      </SceneLabel3D>
    </group>
  );
}

/**
 * Renders scalable 3D part labels over the stationary see-through robot.
 */
export function PartLabels3D({ robotId, q, visible, labelSize = 13 }) {
  const anchors = useMemo(() => {
    if (!visible) return [];
    return getPartLabelAnchors(robotId, q);
  }, [robotId, q, visible]);

  if (!visible) return null;

  const padX = Math.max(6, Math.round(labelSize * 0.55));
  const padY = Math.max(2, Math.round(labelSize * 0.2));

  return (
    <group>
      {anchors.map((a) => (
        <group key={a.id} position={a.pos}>
          <mesh>
            <sphereGeometry args={[0.018, 10, 10]} />
            <meshBasicMaterial color="#0284c7" />
          </mesh>
          <SceneLabel3D>
            <div
              className="pointer-events-none whitespace-nowrap rounded border border-slate-300/90 bg-white/95 font-semibold leading-tight text-slate-900 shadow-sm"
              style={{
                fontSize: `${labelSize}px`,
                padding: `${padY}px ${padX}px`,
              }}
            >
              {a.label}
            </div>
          </SceneLabel3D>
        </group>
      ))}
    </group>
  );
}

/**
 * Renders a floating 3D name badge directly on the currently clicked robot part.
 */
export function SelectedPartLabel3D({ robotId, q, selectedPartId, parts }) {
  const anchor = useMemo(() => {
    if (!selectedPartId) return null;
    const anchors = getPartLabelAnchors(robotId, q);
    return anchors.find((a) => a.id === selectedPartId) || null;
  }, [robotId, q, selectedPartId]);

  const part = selectedPartId && parts ? parts[selectedPartId] : null;
  if (!anchor || !part) return null;

  const jointColor =
    part.jointIndex !== null && part.jointIndex !== undefined
      ? JOINT_COLORS[part.jointIndex]
      : null;

  return (
    <group position={anchor.pos}>
      <mesh>
        <sphereGeometry args={[0.022, 12, 12]} />
        <meshBasicMaterial color="#0284c7" />
      </mesh>
      <SceneLabel3D>
        <div className="pointer-events-none inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-sky-300 bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-900 shadow-md">
          {jointColor && (
            <span
              className="rounded px-1 py-0.5 text-[10px] font-bold text-white"
              style={{ backgroundColor: jointColor.hex }}
            >
              {jointColor.tag}
            </span>
          )}
          <span>{part.name}</span>
        </div>
      </SceneLabel3D>
    </group>
  );
}
