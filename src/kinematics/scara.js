import {
  clamp,
  cleanZero,
  computeDHChain,
  degToRad,
  det3x3,
  manipulabilityIndex,
  mat4Identity,
  radToDeg,
  validateJointLimits,
  wrapAngleDeg,
} from './math.js';

/**
 * SCARA (RRP) Robot Kinematics
 * L1 = 1.0 m (shoulder link), L2 = 0.75 m (elbow link)
 * J1 (t1): Shoulder rotation around vertical Z (degrees)
 * J2 (t2): Elbow rotation around vertical Z (degrees)
 * J3 (z): Vertical quill height (metres)
 */

export const L1 = 1.0;
export const L2 = 0.75;

export const KINEMATICS_META = {
  id: 'scara',
  name: 'SCARA',
  configuration: 'RRP',
  dof: 3,
  dhConvention: 'Standard DH',
  lengths: { L1, L2 },
  joints: [
    { key: 't1', label: 'Shoulder Angle', symbol: 'θ₁', type: 'R', unit: '°', min: -110, max: 110, home: 25 },
    { key: 't2', label: 'Elbow Angle', symbol: 'θ₂', type: 'R', unit: '°', min: -140, max: 140, home: -50 },
    { key: 'z', label: 'Quill Height', symbol: 'z', type: 'P', unit: 'm', min: 0.2, max: 1.0, home: 0.6 },
  ],
};

export const LIMITS = KINEMATICS_META.joints.map(({ min, max }) => ({ min, max }));
export const BASE_TRANSFORM = mat4Identity();

/** Check if joint vector [t1Deg, t2Deg, z] is within physical limits. */
export function checkLimits(q) {
  return validateJointLimits(q, KINEMATICS_META.joints);
}

/** Build Standard DH table for [t1Deg, t2Deg, z]. */
export function getDHTable(q) {
  const [t1Deg, t2Deg, z] = q;
  return [
    { joint: 'J1 (θ₁)', type: 'R', thetaDeg: t1Deg, d: 0, a: L1, alphaDeg: 0 },
    { joint: 'J2 (θ₂)', type: 'R', thetaDeg: t2Deg, d: 0, a: L2, alphaDeg: 0 },
    { joint: 'J3 (z)', type: 'P', thetaDeg: 0, d: z, a: 0, alphaDeg: 0 },
  ];
}

/**
 * Forward Kinematics:
 *   x = L1 * cos(t1) + L2 * cos(t1 + t2)
 *   y = L1 * sin(t1) + L2 * sin(t1 + t2)
 *   z = z
 */
export function fk(q) {
  const [t1Deg, t2Deg, z] = q;
  const t1 = degToRad(t1Deg);
  const t2 = degToRad(t2Deg);

  const elbowX = L1 * Math.cos(t1);
  const elbowY = L1 * Math.sin(t1);

  const position = {
    x: cleanZero(elbowX + L2 * Math.cos(t1 + t2)),
    y: cleanZero(elbowY + L2 * Math.sin(t1 + t2)),
    z: cleanZero(z),
  };

  const dhTable = getDHTable(q);
  const dhChain = computeDHChain(BASE_TRANSFORM, dhTable);

  return {
    position,
    dhTable,
    baseTransform: BASE_TRANSFORM,
    ...dhChain,
    linkPositions: {
      base: { x: 0, y: 0, z: 0 },
      shoulder: { x: 0, y: 0, z: position.z },
      elbow: { x: cleanZero(elbowX), y: cleanZero(elbowY), z: position.z },
      wrist: position,
    },
  };
}

/**
 * Inverse Kinematics:
 * Solves planar 2-link RR equations in XY for left-arm (t2 > 0) and right-arm (t2 < 0) branches,
 * plus direct prismatic z.
 */
export function ik(target) {
  const dSq = target.x * target.x + target.y * target.y;
  const r = Math.sqrt(dSq);
  const maxReach = L1 + L2;
  const minGeoReach = Math.abs(L1 - L2);
  const tol = 1e-7;

  const reasons = [];
  if (target.z < 0.2 - tol || target.z > 1.0 + tol) {
    reasons.push(`Target Z = ${target.z.toFixed(3)} m is outside [0.2, 1.0] m.`);
  }
  if (r > maxReach + tol) {
    reasons.push(
      `Target XY distance (${r.toFixed(3)} m) exceeds maximum reach L1 + L2 = ${maxReach.toFixed(2)} m.`
    );
  }
  if (r < minGeoReach - tol) {
    reasons.push(
      `Target XY distance (${r.toFixed(3)} m) is inside minimum geometric radius |L1 - L2| = ${minGeoReach.toFixed(2)} m.`
    );
  }

  if (r > maxReach + tol || r < minGeoReach - tol) {
    return {
      reachable: false,
      solutions: [],
      rejected: [],
      reasons,
    };
  }

  const cosT2 = clamp((dSq - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
  const absT2Rad = Math.acos(cosT2);

  // If t2 == 0 (straight elbow), left and right arm branches coincide.
  const branches =
    absT2Rad < 1e-9
      ? [{ sign: 1, label: 'Straight Elbow (Boundary)', config: 'straight' }]
      : [
          { sign: 1, label: 'Left-Arm (Elbow +)', config: 'left' },
          { sign: -1, label: 'Right-Arm (Elbow -)', config: 'right' },
        ];

  const solutions = [];
  const rejected = [];

  for (const branch of branches) {
    const t2Rad = branch.sign * absT2Rad;
    const t1Rad =
      Math.atan2(target.y, target.x) -
      Math.atan2(L2 * Math.sin(t2Rad), L1 + L2 * Math.cos(t2Rad));

    const t1Deg = cleanZero(wrapAngleDeg(radToDeg(t1Rad)));
    const t2Deg = cleanZero(wrapAngleDeg(radToDeg(t2Rad)));
    const candidate = [t1Deg, t2Deg, target.z];
    const check = checkLimits(candidate);

    if (check.valid) {
      solutions.push({
        q: check.clamped,
        label: branch.label,
        branch: { config: branch.config },
      });
    } else {
      rejected.push({
        q: candidate,
        label: branch.label,
        reasons: check.violations.map((v) => v.reason),
      });
    }
  }

  if (solutions.length > 0) {
    return {
      reachable: true,
      solutions,
      rejected,
      reasons: [],
    };
  }

  const uniqueReasons = Array.from(new Set(rejected.flatMap((rej) => rej.reasons)));
  return {
    reachable: false,
    solutions: [],
    rejected,
    reasons: [
      'Target XY radius is geometrically reachable, but all elbow branches violate joint limits:',
      ...uniqueReasons,
    ],
  };
}

/**
 * Linear-velocity Jacobian J_v mapping [t1Dot(rad/s), t2Dot(rad/s), zDot(m/s)]^T -> [vx, vy, vz]^T:
 *   [ -L1*sin(t1) - L2*sin(t1+t2)   -L2*sin(t1+t2)   0 ]
 *   [  L1*cos(t1) + L2*cos(t1+t2)    L2*cos(t1+t2)   0 ]
 *   [              0                       0         1 ]
 * Determinant = L1 * L2 * sin(t2).
 */
export function jacobian(q) {
  const [t1Deg, t2Deg] = q;
  const t1 = degToRad(t1Deg);
  const t2 = degToRad(t2Deg);

  const s1 = Math.sin(t1);
  const c1 = Math.cos(t1);
  const s12 = Math.sin(t1 + t2);
  const c12 = Math.cos(t1 + t2);

  const matrix = [
    [cleanZero(-L1 * s1 - L2 * s12), cleanZero(-L2 * s12), 0],
    [cleanZero(L1 * c1 + L2 * c12), cleanZero(L2 * c12), 0],
    [0, 0, 1],
  ];

  const determinant = det3x3(matrix);
  const singularities = [];

  if (Math.abs(Math.sin(t2)) < 0.08) {
    singularities.push({
      type: 'straight-elbow',
      severity: Math.abs(Math.sin(t2)) < 0.02 ? 'critical' : 'warning',
      message:
        'Straight-elbow boundary singularity (θ₂ ≈ 0°): upper and lower arms align, so the wrist cannot move radially in XY.',
    });
  }

  return {
    matrix,
    determinant: cleanZero(determinant),
    manipulability: manipulabilityIndex(matrix),
    singularities,
  };
}

/** Convenience check returning whether a target { x, y, z } is reachable. */
export function isReachable(target) {
  return ik(target).reachable;
}
