import { getKinematics } from '../../kinematics/index.js';
import { clamp } from '../../kinematics/math.js';

/**
 * Realistic illustrative joint speed limits for educational safety warnings:
 * Revolute joints: 120 deg/s, Prismatic joints: 0.85 m/s.
 */
export function getJointSpeedLimits(joints) {
  return joints.map((j) => (j.type === 'R' ? 120 : 0.85));
}

/**
 * Evaluates normalized time-scaling s(tau), ds/dtau, and d^2s/dtau^2 for tau in [0, 1].
 */
export function evaluateTimeScaling(profile, tauRaw) {
  const tau = clamp(tauRaw, 0, 1);

  if (profile === 'trapezoidal') {
    const tb = 0.25;
    const a = 1 / (tb * (1 - tb));
    if (tau < tb) {
      return {
        s: 0.5 * a * tau * tau,
        sd: a * tau,
        sdd: a,
      };
    }
    if (tau <= 1 - tb) {
      return {
        s: 0.5 * a * tb * tb + a * tb * (tau - tb),
        sd: a * tb,
        sdd: 0,
      };
    }
    const rem = 1 - tau;
    return {
      s: 1 - 0.5 * a * rem * rem,
      sd: a * rem,
      sdd: -a,
    };
  }

  if (profile === 'cubic') {
    return {
      s: 3 * tau * tau - 2 * tau * tau * tau,
      sd: 6 * tau - 6 * tau * tau,
      sdd: 6 - 12 * tau,
    };
  }

  // Default: 'quintic' (zero velocity and zero acceleration at endpoints)
  const t2 = tau * tau;
  const t3 = t2 * tau;
  const t4 = t3 * tau;
  const t5 = t4 * tau;
  return {
    s: 10 * t3 - 15 * t4 + 6 * t5,
    sd: 30 * t2 - 60 * t3 + 30 * t4,
    sdd: 60 * tau - 180 * t2 + 120 * t3,
  };
}

function sub3(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add3(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale3(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function len3(a) {
  return Math.sqrt(dot3(a, a));
}

function norm3(a) {
  const l = len3(a);
  return l > 1e-12 ? scale3(a, 1 / l) : { x: 1, y: 0, z: 0 };
}

function lerpPoint(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/**
 * Fits a unique 3D circle passing through p0 -> p1 (via) -> p2 (end).
 * Returns an evaluator function(s in [0, 1]) -> { x, y, z }.
 */
export function fitCircle3D(p0, p1, p2) {
  const a = sub3(p1, p0);
  const b = sub3(p2, p0);
  const n = cross3(a, b);
  const nLen = len3(n);
  const aLen = len3(a);

  if (nLen < 1e-5 || aLen < 1e-5) {
    return { valid: false, reason: 'Points are nearly collinear; using linear interpolation.' };
  }

  const u = scale3(a, 1 / aLen);
  const w = scale3(n, 1 / nLen);
  const v = cross3(w, u);

  const x1 = aLen;
  const x2 = dot3(b, u);
  const y2 = dot3(b, v);

  if (Math.abs(y2) < 1e-5) {
    return { valid: false, reason: 'Points are nearly collinear; using linear interpolation.' };
  }

  const cx = x1 * 0.5;
  const cy = (x2 * x2 + y2 * y2 - x1 * x2) / (2 * y2);

  const center = add3(p0, add3(scale3(u, cx), scale3(v, cy)));
  const r0 = sub3(p0, center);
  const r1 = sub3(p1, center);
  const r2 = sub3(p2, center);
  const radius = len3(r0);

  const ang0 = Math.atan2(dot3(r0, v), dot3(r0, u));
  let ang1 = Math.atan2(dot3(r1, v), dot3(r1, u));
  let ang2 = Math.atan2(dot3(r2, v), dot3(r2, u));

  // Unwrap ang1 and ang2 so the sweep moves monotonically from p0 through p1 to p2
  const wrapPositive = (aVal, ref) => {
    let out = aVal;
    while (out < ref) out += 2 * Math.PI;
    while (out - ref >= 2 * Math.PI) out -= 2 * Math.PI;
    return out;
  };

  const pos1 = wrapPositive(ang1, ang0);
  const pos2 = wrapPositive(ang2, ang0);

  let sweep;
  if (pos1 <= pos2) {
    sweep = pos2;
  } else {
    // Arc goes in the negative angular direction from ang0 through p1 to p2
    sweep = pos2 - 2 * Math.PI;
  }

  return {
    valid: true,
    center,
    radius,
    evaluate: (s) => {
      const ang = ang0 + s * sweep;
      return add3(
        center,
        add3(scale3(u, radius * Math.cos(ang)), scale3(v, radius * Math.sin(ang)))
      );
    },
  };
}

/**
 * Solves IK and chooses the branch nearest in normalized joint space to qRef.
 */
export function solveNearestIK(kin, target, qRef) {
  const res = kin.ik(target);
  if (!res.reachable || res.solutions.length === 0) {
    return { reachable: false, q: [...qRef], reasons: res.reasons };
  }
  const joints = kin.KINEMATICS_META.joints;
  let best = res.solutions[0].q;
  let bestDist = Infinity;

  for (const sol of res.solutions) {
    let dist = 0;
    for (let i = 0; i < sol.q.length; i++) {
      const span = Math.max(1e-6, joints[i].max - joints[i].min);
      const diff = (sol.q[i] - qRef[i]) / span;
      dist += diff * diff;
    }
    if (dist < bestDist) {
      bestDist = dist;
      best = sol.q;
    }
  }

  return { reachable: true, q: best, reasons: [] };
}

/**
 * Curated initial 4-waypoint demo program for each robot.
 */
export function getDefaultWaypoints(robotId) {
  const kin = getKinematics(robotId);
  const presets = {
    cartesian: [
      { id: 'wp-1', name: 'Start Left', q: [-0.65, -0.45, 0.55] },
      { id: 'wp-2', name: 'Mid Peak', q: [0.0, 0.15, 1.25] },
      { id: 'wp-3', name: 'Right Station', q: [0.65, 0.45, 0.55] },
      { id: 'wp-4', name: 'Home Clear', q: [0.0, 0.0, 0.9] },
    ],
    cylindrical: [
      { id: 'wp-1', name: 'Feeder Pick', q: [-55, 0.55, 1.15] },
      { id: 'wp-2', name: 'Lift Clear', q: [0, 1.25, 0.85] },
      { id: 'wp-3', name: 'Chuck Place', q: [65, 0.65, 1.25] },
      { id: 'wp-4', name: 'Standby', q: [0, 0.9, 1.0] },
    ],
    spherical: [
      { id: 'wp-1', name: 'Press Extract', q: [-50, -5, 1.3] },
      { id: 'wp-2', name: 'High Arc', q: [5, 42, 1.05] },
      { id: 'wp-3', name: 'Quench Drop', q: [60, -10, 1.35] },
      { id: 'wp-4', name: 'Home Pose', q: [0, 20, 1.1] },
    ],
    articulated: [
      { id: 'wp-1', name: 'Conveyor Pick', q: [-45, 25, -55] },
      { id: 'wp-2', name: 'Mid Lift', q: [0, 65, -50] },
      { id: 'wp-3', name: 'Pallet Place', q: [55, 30, -60] },
      { id: 'wp-4', name: 'Home Pose', q: [0, 45, -65] },
    ],
    scara: [
      { id: 'wp-1', name: 'Tray Pick', q: [-35, -45, 0.42] },
      { id: 'wp-2', name: 'Travel High', q: [10, -70, 0.85] },
      { id: 'wp-3', name: 'Board Insert', q: [45, -40, 0.42] },
      { id: 'wp-4', name: 'Home Pose', q: [25, -50, 0.6] },
    ],
  };

  const list = presets[robotId] || presets.articulated;
  return list.map((wp) => ({
    ...wp,
    position: kin.fk(wp.q).position,
  }));
}

/**
 * Evaluates floor/table collision for the gripper hanging ~0.145 m below the wrist point.
 */
function checkWorkspaceCollision(robotId, wristPos) {
  const gripperTipZ = wristPos.z - 0.145;
  if (gripperTipZ < 0.005) {
    return `Gripper tip reaches Z = ${gripperTipZ.toFixed(3)} m (floor/table collision below 0 m).`;
  }
  if ((robotId === 'cylindrical' || robotId === 'spherical' || robotId === 'articulated') &&
      Math.hypot(wristPos.x, wristPos.y) < 0.24 &&
      wristPos.z < 0.55) {
    return `Wrist (${wristPos.x.toFixed(2)}, ${wristPos.y.toFixed(2)}, ${wristPos.z.toFixed(2)}) m encroaches on central pedestal column.`;
  }
  return null;
}

/**
 * Generates a full sampled trajectory from ordered waypoints, motion type ('ptp'|'lin'|'circ'),
 * velocity profile ('trapezoidal'|'cubic'|'quintic'), and per-move duration (seconds).
 */
export function planTrajectory({
  robotId,
  waypoints,
  motionType = 'ptp',
  profile = 'quintic',
  segmentDuration = 2.0,
  samplesPerSegment = 44,
}) {
  const kin = getKinematics(robotId);
  const joints = kin.KINEMATICS_META.joints;
  const speedLimits = getJointSpeedLimits(joints);

  if (!waypoints || waypoints.length < 2) {
    return {
      samples: [],
      pathPoints: [],
      unsafePoints: [],
      flags: [],
      totalDuration: 0,
      speedLimits,
      notes: ['Add at least 2 waypoints to plan and replay a trajectory.'],
    };
  }

  const samples = [];
  const flags = [];
  const notes = [];
  const seenFlags = new Set();

  const pushFlag = (type, time, message) => {
    const key = `${type}:${message}`;
    if (!seenFlags.has(key)) {
      seenFlags.add(key);
      flags.push({ type, time: Number(time.toFixed(2)), message });
    }
  };

  let timeCursor = 0;

  // Build segments: in CIRC mode, pair (i, i+1, i+2) for circular arcs when available
  const segList = [];
  if (motionType === 'circ' && waypoints.length >= 3) {
    let i = 0;
    while (i + 2 < waypoints.length) {
      segList.push({
        kind: 'circ',
        wpStart: waypoints[i],
        wpVia: waypoints[i + 1],
        wpEnd: waypoints[i + 2],
        duration: segmentDuration * 1.4,
      });
      i += 2;
    }
    if (i < waypoints.length - 1) {
      segList.push({
        kind: 'lin',
        wpStart: waypoints[i],
        wpEnd: waypoints[i + 1],
        duration: segmentDuration,
      });
      notes.push('Final remaining segment uses LIN because CIRC requires pairs of (Via + End) points.');
    }
  } else {
    if (motionType === 'circ' && waypoints.length < 3) {
      notes.push('CIRC requires at least 3 waypoints (Start -> Via -> End); falling back to LIN.');
    }
    for (let i = 0; i < waypoints.length - 1; i++) {
      segList.push({
        kind: motionType === 'ptp' ? 'ptp' : 'lin',
        wpStart: waypoints[i],
        wpEnd: waypoints[i + 1],
        duration: segmentDuration,
      });
    }
  }

  let runningQ = [...waypoints[0].q];

  for (let segIdx = 0; segIdx < segList.length; segIdx++) {
    const seg = segList[segIdx];
    const T = Math.max(0.25, seg.duration);
    const pStart = kin.fk(seg.wpStart.q).position;
    const pEnd = kin.fk(seg.wpEnd.q).position;

    let circle = null;
    if (seg.kind === 'circ') {
      const pVia = kin.fk(seg.wpVia.q).position;
      circle = fitCircle3D(pStart, pVia, pEnd);
      if (!circle.valid) {
        notes.push(`Segment ${segIdx + 1}: ${circle.reason}`);
      }
    }

    const startStep = segIdx === 0 ? 0 : 1;
    for (let k = startStep; k <= samplesPerSegment; k++) {
      const tau = k / samplesPerSegment;
      const t = timeCursor + tau * T;
      const { s, sd, sdd } = evaluateTimeScaling(profile, tau);

      let q;
      let reachable = true;
      let ikReasons = [];

      if (seg.kind === 'ptp') {
        q = seg.wpStart.q.map((q0, j) => q0 + s * (seg.wpEnd.q[j] - q0));
      } else if (seg.kind === 'circ' && circle && circle.valid) {
        const target = circle.evaluate(s);
        const solved = solveNearestIK(kin, target, runningQ);
        q = solved.q;
        reachable = solved.reachable;
        ikReasons = solved.reasons;
      } else {
        const target = lerpPoint(pStart, pEnd, s);
        const solved = solveNearestIK(kin, target, runningQ);
        q = solved.q;
        reachable = solved.reachable;
        ikReasons = solved.reasons;
      }

      runningQ = q;
      const limitCheck = kin.checkLimits(q);
      const wrist = kin.fk(q).position;
      const collisionMsg = checkWorkspaceCollision(robotId, wrist);

      // Compute joint velocities & accelerations:
      // Exact analytical derivatives for PTP, central/backward finite diff for IK paths
      let qd = [0, 0, 0];
      let qdd = [0, 0, 0];

      if (seg.kind === 'ptp') {
        for (let j = 0; j < 3; j++) {
          const dq = seg.wpEnd.q[j] - seg.wpStart.q[j];
          qd[j] = (dq * sd) / T;
          qdd[j] = (dq * sdd) / (T * T);
        }
      }

      const unsafe = !reachable || !limitCheck.valid || Boolean(collisionMsg);
      if (!reachable) {
        pushFlag('unreachable', t, ikReasons[0] || 'Linear/circular path leaves reachable workspace.');
      }
      if (!limitCheck.valid) {
        pushFlag('joint-limit', t, limitCheck.violations[0].reason);
      }
      if (collisionMsg) {
        pushFlag('collision', t, collisionMsg);
      }

      samples.push({
        t: Number(t.toFixed(4)),
        q,
        qd,
        qdd,
        wrist,
        unsafe,
        segKind: seg.kind,
      });
    }

    timeCursor += T;
  }

  // Numerical velocity & acceleration pass for LIN/CIRC samples + speed-limit flag checks
  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    if (cur.segKind !== 'ptp') {
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      const dt = Math.max(1e-5, next.t - prev.t);
      cur.qd = [0, 1, 2].map((j) => (next.q[j] - prev.q[j]) / dt);
    }
  }

  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    if (cur.segKind !== 'ptp') {
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      const dt = Math.max(1e-5, next.t - prev.t);
      cur.qdd = [0, 1, 2].map((j) => (next.qd[j] - prev.qd[j]) / dt);
    }

    for (let j = 0; j < 3; j++) {
      if (Math.abs(cur.qd[j]) > speedLimits[j] + 1e-3) {
        cur.unsafe = true;
        pushFlag(
          'speed-limit',
          cur.t,
          `J${j + 1} (${joints[j].symbol}) speed ${Math.abs(cur.qd[j]).toFixed(1)} ${joints[j].unit}/s exceeds limit ${speedLimits[j]} ${joints[j].unit}/s.`
        );
      }
    }
  }

  const pathPoints = samples.map((s) => [s.wrist.x, s.wrist.y, s.wrist.z]);

  return {
    samples,
    pathPoints,
    flags,
    notes,
    totalDuration: timeCursor,
    speedLimits,
  };
}

/**
 * Evaluates a planned trajectory at playback time t in [0, totalDuration].
 */
export function sampleTrajectoryAtTime(plan, timeSec) {
  const { samples, totalDuration } = plan;
  if (!samples || samples.length === 0) return null;
  if (timeSec <= 0) return samples[0];
  if (timeSec >= totalDuration) return samples[samples.length - 1];

  // Binary search for surrounding samples
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= timeSec) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(1e-6, b.t - a.t);
  const alpha = clamp((timeSec - a.t) / span, 0, 1);

  return {
    t: timeSec,
    q: a.q.map((v, j) => v + alpha * (b.q[j] - v)),
    qd: a.qd.map((v, j) => v + alpha * (b.qd[j] - v)),
    qdd: a.qdd.map((v, j) => v + alpha * (b.qdd[j] - v)),
    wrist: lerpPoint(a.wrist, b.wrist, alpha),
    unsafe: a.unsafe || b.unsafe,
  };
}
