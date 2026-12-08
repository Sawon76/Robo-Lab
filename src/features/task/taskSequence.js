import { getKinematics } from '../../kinematics/index.js';
import { getRobotConfig } from '../../robots/index.js';
import { clamp } from '../../kinematics/math.js';

/**
 * Smoothstep easing t in [0, 1] -> [0, 1] with zero velocity at endpoints.
 */
function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpJoints(qA, qB, t) {
  const s = smoothstep(t);
  return qA.map((v, idx) => lerp(v, qB[idx], s));
}

/**
 * Computes a Three.js world camera position [x, y, z] orbiting smoothly around [0, 0.85, 0].
 * Azimuth 0 deg = +Z front; 90 deg = +X right side.
 */
function orbitCameraPos(azimuthDeg, radius, heightY) {
  const rad = (azimuthDeg * Math.PI) / 180;
  return [
    Number((radius * Math.sin(rad)).toFixed(4)),
    heightY,
    Number((radius * Math.cos(rad)).toFixed(4)),
  ];
}

/**
 * Picks the IK solution closest in joint space to reference joints qRef
 * so the robot never flips branches mid-motion.
 */
function solveNearestIK(kin, target, qRef) {
  const res = kin.ik(target);
  if (!res.reachable || res.solutions.length === 0) {
    return qRef;
  }
  let best = res.solutions[0].q;
  let bestDist = Infinity;
  for (const sol of res.solutions) {
    let d = 0;
    for (let i = 0; i < sol.q.length; i++) {
      const diff = sol.q[i] - qRef[i];
      d += diff * diff;
    }
    if (d < bestDist) {
      bestDist = d;
      best = sol.q;
    }
  }
  return best;
}

/**
 * Interpolates a straight line in Cartesian space from pA to pB and solves IK at t in [0, 1].
 */
function solveLinearMove(kin, pA, pB, t, qRef) {
  const s = smoothstep(t);
  const target = {
    x: lerp(pA.x, pB.x, s),
    y: lerp(pA.y, pB.y, s),
    z: lerp(pA.z, pB.z, s),
  };
  return solveNearestIK(kin, target, qRef);
}

/**
 * Builds the ordered list of timeline segments for:
 *   1) Guided Joint Intro (stationary part labels + individual J1, J2, J3 sweeps)
 *   2) One Complete Round-Trip Task Cycle:
 *      - Forward leg:  Table 1 -> Table 2 -> Home
 *      - Return leg:   Table 2 -> Table 1 -> Home
 * After totalDuration, live playback loops seamlessly from taskStartTime so the intro
 * only plays on the first pass while the round-trip task repeats continuously.
 */
export function buildRobotTimeline(robotId) {
  const config = getRobotConfig(robotId);
  const kin = getKinematics(robotId);
  const joints = config.joints;
  const homeQ = joints.map((j) => j.home);
  const task = config.task;

  const pickAbove = { x: task.pick.x, y: task.pick.y, z: task.safeZ };
  const placeAbove = { x: task.place.x, y: task.place.y, z: task.safeZ };

  const qPickAbove = solveNearestIK(kin, pickAbove, homeQ);
  const qPick = solveNearestIK(kin, task.pick, qPickAbove);
  const qPlaceAbove = solveNearestIK(kin, placeAbove, qPickAbove);
  const qPlace = solveNearestIK(kin, task.place, qPlaceAbove);

  const gripOpenVal = 0.048;
  const gripClosedVal = 0.014;

  // Helper to sweep a single joint min -> max -> home smoothly
  const sweepSingleJoint = (jointIdx, u) => {
    const j = joints[jointIdx];
    const q = [...homeQ];
    if (u < 0.25) {
      q[jointIdx] = lerp(j.home, j.min, smoothstep(u / 0.25));
    } else if (u < 0.75) {
      q[jointIdx] = lerp(j.min, j.max, smoothstep((u - 0.25) / 0.5));
    } else {
      q[jointIdx] = lerp(j.max, j.home, smoothstep((u - 0.75) / 0.25));
    }
    return q;
  };

  const isCartesian = robotId === 'cartesian';
  const camRadius = isCartesian ? 5.65 : 5.25;
  const camHeight = isCartesian ? 2.95 : 2.7;
  const introAz = 45;
  const pickAz = isCartesian ? 26 : 36;
  const placeAz = isCartesian ? 70 : 84;
  const introCamPos = orbitCameraPos(introAz, camRadius, camHeight);

  const segments = [
    {
      id: 'intro-zoom',
      chapter: 'intro',
      label: 'Inspect Parts',
      duration: 2.8,
      evaluate: () => ({
        q: homeQ,
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.pick },
        activeJointIndex: null,
        armOpacity: 0.42,
        showPartLabels: true,
        zoomIn: false,
        cameraPos: introCamPos,
        caption: `${config.name} (${config.configuration}): Holding steady with see-through links to identify each mechanical part.`,
      }),
    },
    ...joints.map((joint, idx) => ({
      id: `intro-j${idx + 1}`,
      chapter: 'intro',
      label: `Move J${idx + 1} (${joint.symbol})`,
      duration: 3.2,
      evaluate: (u) => {
        const q = sweepSingleJoint(idx, u);
        const motionWord = joint.type === 'R' ? 'rotates' : 'slides';
        return {
          q,
          gripOpen: gripOpenVal,
          holdingPart: false,
          partPos: { ...task.pick },
          activeJointIndex: idx,
          armOpacity: 0.45,
          showPartLabels: false,
          zoomIn: false,
          cameraPos: introCamPos,
          caption: `J${idx + 1} · ${joint.label} (${joint.type === 'R' ? 'Revolute' : 'Prismatic'}) ${motionWord} across [${joint.min}, ${joint.max}] ${joint.unit}.`,
        };
      },
    })),

    // Forward Trip: Table 1 -> Table 2 -> Home
    {
      id: 'task-approach',
      chapter: 'task',
      label: '1. Approach Table 1',
      duration: 1.4,
      evaluate: (u) => ({
        q: lerpJoints(homeQ, qPickAbove, u),
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.pick },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(lerp(introAz, pickAz, smoothstep(u)), camRadius, camHeight),
        caption: `${task.title} — Approaching above Table 1 to pick the workpiece.`,
      }),
    },
    {
      id: 'task-descend',
      chapter: 'task',
      label: '2. Descend Table 1',
      duration: 1.2,
      evaluate: (u) => ({
        q: solveLinearMove(kin, pickAbove, task.pick, u, qPickAbove),
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.pick },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(pickAz, camRadius, camHeight),
        caption: `${task.title} — Lowering vertically to grasp the part on Table 1.`,
      }),
    },
    {
      id: 'task-grip',
      chapter: 'task',
      label: '3. Grip at Table 1',
      duration: 0.7,
      evaluate: (u) => ({
        q: qPick,
        gripOpen: lerp(gripOpenVal, gripClosedVal, smoothstep(u)),
        holdingPart: u > 0.65,
        partPos: { ...task.pick },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(pickAz, camRadius, camHeight),
        caption: `${task.title} — Closing parallel two-finger jaws on the workpiece.`,
      }),
    },
    {
      id: 'task-lift',
      chapter: 'task',
      label: '4. Lift from Table 1',
      duration: 1.2,
      evaluate: (u) => {
        const q = solveLinearMove(kin, task.pick, pickAbove, u, qPick);
        const wrist = kin.fk(q).position;
        const az = lerp(pickAz, lerp(pickAz, placeAz, 0.2), smoothstep(u));
        return {
          q,
          gripOpen: gripClosedVal,
          holdingPart: true,
          partPos: wrist,
          activeJointIndex: null,
          armOpacity: 1,
          showPartLabels: false,
          zoomIn: false,
          cameraPos: orbitCameraPos(az, camRadius, camHeight + 0.1 * smoothstep(u)),
          caption: `${task.title} — Lifting straight upward clear of Table 1.`,
        };
      },
    },
    {
      id: 'task-travel',
      chapter: 'task',
      label: '5. Move to Table 2',
      duration: 1.7,
      evaluate: (u) => {
        const q = lerpJoints(qPickAbove, qPlaceAbove, u);
        const wrist = kin.fk(q).position;
        const az = lerp(lerp(pickAz, placeAz, 0.2), lerp(pickAz, placeAz, 0.85), smoothstep(u));
        return {
          q,
          gripOpen: gripClosedVal,
          holdingPart: true,
          partPos: wrist,
          activeJointIndex: null,
          armOpacity: 1,
          showPartLabels: false,
          zoomIn: false,
          cameraPos: orbitCameraPos(az, camRadius, camHeight + 0.15),
          caption: `${task.title} — Transferring the workpiece from Table 1 to Table 2.`,
        };
      },
    },
    {
      id: 'task-place',
      chapter: 'task',
      label: '6. Place on Table 2',
      duration: 1.2,
      evaluate: (u) => {
        const q = solveLinearMove(kin, placeAbove, task.place, u, qPlaceAbove);
        const wrist = kin.fk(q).position;
        const az = lerp(lerp(pickAz, placeAz, 0.85), placeAz, smoothstep(u));
        return {
          q,
          gripOpen: gripClosedVal,
          holdingPart: true,
          partPos: wrist,
          activeJointIndex: null,
          armOpacity: 1,
          showPartLabels: false,
          zoomIn: false,
          cameraPos: orbitCameraPos(az, camRadius, camHeight + 0.15 - 0.1 * smoothstep(u)),
          caption: `${task.title} — Descending linearly onto Table 2.`,
        };
      },
    },
    {
      id: 'task-release',
      chapter: 'task',
      label: '7. Release at Table 2',
      duration: 0.7,
      evaluate: (u) => ({
        q: qPlace,
        gripOpen: lerp(gripClosedVal, gripOpenVal, smoothstep(u)),
        holdingPart: false,
        partPos: { ...task.place },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(placeAz, camRadius, camHeight + 0.05),
        caption: `${task.title} — Opening gripper jaws to place the workpiece on Table 2.`,
      }),
    },
    {
      id: 'task-retract',
      chapter: 'task',
      label: '8. Retract Table 2',
      duration: 1.1,
      evaluate: (u) => ({
        q: solveLinearMove(kin, task.place, placeAbove, u, qPlace),
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.place },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(placeAz, camRadius, camHeight + 0.05),
        caption: `${task.title} — Retracting vertically above Table 2.`,
      }),
    },
    {
      id: 'task-home-mid',
      chapter: 'task',
      label: '9. Return Home',
      duration: 1.3,
      evaluate: (u) => ({
        q: lerpJoints(qPlaceAbove, homeQ, u),
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.place },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(lerp(placeAz, placeAz - 6, smoothstep(u)), camRadius, camHeight),
        caption: `${task.title} — Returning to the home pose before fetching from Table 2.`,
      }),
    },

    // Return Trip: Table 2 -> Table 1 -> Home
    {
      id: 'task-ret-approach',
      chapter: 'task',
      label: '10. Approach Table 2',
      duration: 1.4,
      evaluate: (u) => ({
        q: lerpJoints(homeQ, qPlaceAbove, u),
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.place },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(lerp(placeAz - 6, placeAz, smoothstep(u)), camRadius, camHeight),
        caption: `${task.title} — Approaching above Table 2 to return the workpiece.`,
      }),
    },
    {
      id: 'task-ret-descend',
      chapter: 'task',
      label: '11. Descend Table 2',
      duration: 1.2,
      evaluate: (u) => ({
        q: solveLinearMove(kin, placeAbove, task.place, u, qPlaceAbove),
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.place },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(placeAz, camRadius, camHeight),
        caption: `${task.title} — Lowering vertically to pick the workpiece from Table 2.`,
      }),
    },
    {
      id: 'task-ret-grip',
      chapter: 'task',
      label: '12. Grip at Table 2',
      duration: 0.7,
      evaluate: (u) => ({
        q: qPlace,
        gripOpen: lerp(gripOpenVal, gripClosedVal, smoothstep(u)),
        holdingPart: u > 0.65,
        partPos: { ...task.place },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(placeAz, camRadius, camHeight),
        caption: `${task.title} — Closing jaws onto the workpiece at Table 2.`,
      }),
    },
    {
      id: 'task-ret-lift',
      chapter: 'task',
      label: '13. Lift from Table 2',
      duration: 1.2,
      evaluate: (u) => {
        const q = solveLinearMove(kin, task.place, placeAbove, u, qPlace);
        const wrist = kin.fk(q).position;
        const az = lerp(placeAz, lerp(placeAz, pickAz, 0.2), smoothstep(u));
        return {
          q,
          gripOpen: gripClosedVal,
          holdingPart: true,
          partPos: wrist,
          activeJointIndex: null,
          armOpacity: 1,
          showPartLabels: false,
          zoomIn: false,
          cameraPos: orbitCameraPos(az, camRadius, camHeight + 0.1 * smoothstep(u)),
          caption: `${task.title} — Lifting straight upward clear of Table 2.`,
        };
      },
    },
    {
      id: 'task-ret-travel',
      chapter: 'task',
      label: '14. Move to Table 1',
      duration: 1.7,
      evaluate: (u) => {
        const q = lerpJoints(qPlaceAbove, qPickAbove, u);
        const wrist = kin.fk(q).position;
        const az = lerp(lerp(placeAz, pickAz, 0.2), lerp(placeAz, pickAz, 0.85), smoothstep(u));
        return {
          q,
          gripOpen: gripClosedVal,
          holdingPart: true,
          partPos: wrist,
          activeJointIndex: null,
          armOpacity: 1,
          showPartLabels: false,
          zoomIn: false,
          cameraPos: orbitCameraPos(az, camRadius, camHeight + 0.15),
          caption: `${task.title} — Returning the workpiece from Table 2 back to Table 1.`,
        };
      },
    },
    {
      id: 'task-ret-place',
      chapter: 'task',
      label: '15. Place on Table 1',
      duration: 1.2,
      evaluate: (u) => {
        const q = solveLinearMove(kin, pickAbove, task.pick, u, qPickAbove);
        const wrist = kin.fk(q).position;
        const az = lerp(lerp(placeAz, pickAz, 0.85), pickAz, smoothstep(u));
        return {
          q,
          gripOpen: gripClosedVal,
          holdingPart: true,
          partPos: wrist,
          activeJointIndex: null,
          armOpacity: 1,
          showPartLabels: false,
          zoomIn: false,
          cameraPos: orbitCameraPos(az, camRadius, camHeight + 0.15 - 0.1 * smoothstep(u)),
          caption: `${task.title} — Descending linearly onto Table 1.`,
        };
      },
    },
    {
      id: 'task-ret-release',
      chapter: 'task',
      label: '16. Release at Table 1',
      duration: 0.7,
      evaluate: (u) => ({
        q: qPick,
        gripOpen: lerp(gripClosedVal, gripOpenVal, smoothstep(u)),
        holdingPart: false,
        partPos: { ...task.pick },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(pickAz, camRadius, camHeight + 0.05),
        caption: `${task.title} — Releasing the workpiece back onto Table 1.`,
      }),
    },
    {
      id: 'task-ret-retract',
      chapter: 'task',
      label: '17. Retract Table 1',
      duration: 1.1,
      evaluate: (u) => ({
        q: solveLinearMove(kin, task.pick, pickAbove, u, qPick),
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.pick },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(pickAz, camRadius, camHeight + 0.05),
        caption: `${task.title} — Retracting vertically above Table 1.`,
      }),
    },
    {
      id: 'task-ret-home',
      chapter: 'task',
      label: '18. Return Home',
      duration: 1.3,
      evaluate: (u) => ({
        q: lerpJoints(qPickAbove, homeQ, u),
        gripOpen: gripOpenVal,
        holdingPart: false,
        partPos: { ...task.pick },
        activeJointIndex: null,
        armOpacity: 1,
        showPartLabels: false,
        zoomIn: false,
        cameraPos: orbitCameraPos(lerp(pickAz, introAz, smoothstep(u)), camRadius, camHeight),
        caption: `${task.title} — Returning to home pose to complete the cycle.`,
      }),
    },
  ];

  let cursor = 0;
  const timedSegments = segments.map((seg) => {
    const start = cursor;
    const end = cursor + seg.duration;
    cursor = end;
    return { ...seg, start, end };
  });

  const taskStartTime =
    timedSegments.find((s) => s.chapter === 'task')?.start ?? 0;

  return {
    segments: timedSegments,
    totalDuration: cursor,
    taskStartTime,
    taskCycleDuration: cursor - taskStartTime,
    waypoints: { qPickAbove, qPick, qPlaceAbove, qPlace },
  };
}

/**
 * Evaluates the timeline state at any time t in [0, totalDuration].
 */
export function evaluateTimeline(timeline, timeSec) {
  const t = clamp(timeSec, 0, timeline.totalDuration);
  const seg =
    timeline.segments.find((s) => t >= s.start && t <= s.end) ||
    timeline.segments[timeline.segments.length - 1];

  const u = seg.duration > 0 ? clamp((t - seg.start) / seg.duration, 0, 1) : 1;
  const frame = seg.evaluate(u);

  return {
    ...frame,
    timeSec: t,
    segmentId: seg.id,
    segmentLabel: seg.label,
    chapter: seg.chapter,
  };
}
