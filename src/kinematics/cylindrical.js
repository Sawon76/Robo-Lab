import {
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
 * Cylindrical (RPP) Robot Kinematics
 * J1: Base rotation theta around Z (degrees)
 * J2: Vertical column lift z along Z (metres)
 * J3: Radial arm extension r outward along the rotated X axis (metres)
 */

export const KINEMATICS_META = {
  id: 'cylindrical',
  name: 'Cylindrical',
  configuration: 'RPP',
  dof: 3,
  dhConvention: 'Standard DH',
  lengths: {},
  joints: [
    { key: 'theta', label: 'Base Rotation', symbol: 'θ', type: 'R', unit: '°', min: -150, max: 150, home: 0 },
    { key: 'z', label: 'Column Lift', symbol: 'z', type: 'P', unit: 'm', min: 0.3, max: 1.6, home: 0.9 },
    { key: 'r', label: 'Radial Reach', symbol: 'r', type: 'P', unit: 'm', min: 0.6, max: 1.6, home: 1.0 },
  ],
};

export const LIMITS = KINEMATICS_META.joints.map(({ min, max }) => ({ min, max }));
export const BASE_TRANSFORM = mat4Identity();

/** Check if joint vector [thetaDeg, z, r] is within physical limits. */
export function checkLimits(q) {
  return validateJointLimits(q, KINEMATICS_META.joints);
}

/** Build Standard DH table for [thetaDeg, z, r]. */
export function getDHTable(q) {
  const [thetaDeg, z, r] = q;
  return [
    { joint: 'J1 (θ)', type: 'R', thetaDeg, d: 0, a: 0, alphaDeg: 0 },
    { joint: 'J2 (z)', type: 'P', thetaDeg: 90, d: z, a: 0, alphaDeg: 90 },
    { joint: 'J3 (r)', type: 'P', thetaDeg: 0, d: r, a: 0, alphaDeg: 0 },
  ];
}

/**
 * Forward Kinematics:
 *   x = r * cos(theta)
 *   y = r * sin(theta)
 *   z = z
 */
export function fk(q) {
  const [thetaDeg, z, r] = q;
  const theta = degToRad(thetaDeg);

  const position = {
    x: cleanZero(r * Math.cos(theta)),
    y: cleanZero(r * Math.sin(theta)),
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
      carriage: { x: 0, y: 0, z: position.z },
      wrist: position,
    },
  };
}

/**
 * Inverse Kinematics:
 *   r = sqrt(x^2 + y^2)
 *   theta = atan2(y, x)
 *   z = z
 * Because r > 0 and |theta| <= 150°, there is at most one valid configuration.
 */
export function ik(target) {
  const r = Math.hypot(target.x, target.y);

  // If the target lies directly on the vertical column axis (r == 0), theta is undefined.
  if (r < 1e-9) {
    const reasons = [
      'Target lies on the central vertical column (r = 0.000 m), inside the minimum radial reach of 0.6 m.',
    ];
    if (target.z < 0.3 - 1e-7 || target.z > 1.6 + 1e-7) {
      reasons.push(`Target Z = ${target.z.toFixed(3)} m is outside [0.3, 1.6] m.`);
    }
    return {
      reachable: false,
      solutions: [],
      rejected: [{ q: [0, target.z, r], label: 'Cylindrical Radial', reasons }],
      reasons,
    };
  }

  const thetaDeg = wrapAngleDeg(radToDeg(Math.atan2(target.y, target.x)));
  const candidate = [cleanZero(thetaDeg), target.z, r];
  const check = checkLimits(candidate);

  if (check.valid) {
    return {
      reachable: true,
      solutions: [
        {
          q: check.clamped,
          label: 'Standard Radial',
          branch: { config: 'radial' },
        },
      ],
      rejected: [],
      reasons: [],
    };
  }

  const reasons = check.violations.map((v) => v.reason);
  return {
    reachable: false,
    solutions: [],
    rejected: [{ q: candidate, label: 'Standard Radial', reasons }],
    reasons,
  };
}

/**
 * Linear-velocity Jacobian J_v mapping [thetaDot(rad/s), zDot(m/s), rDot(m/s)]^T -> [vx, vy, vz]^T:
 *   [ -r*sin(theta)   0   cos(theta) ]
 *   [  r*cos(theta)   0   sin(theta) ]
 *   [       0         1       0      ]
 * Determinant = +r.
 */
export function jacobian(q) {
  const [thetaDeg, , r] = q;
  const theta = degToRad(thetaDeg);
  const ct = Math.cos(theta);
  const st = Math.sin(theta);

  const matrix = [
    [cleanZero(-r * st), 0, cleanZero(ct)],
    [cleanZero(r * ct), 0, cleanZero(st)],
    [0, 1, 0],
  ];

  const determinant = det3x3(matrix);
  const singularities = [];

  // Theoretical singularity occurs at r = 0 (wrist on the Z rotation axis).
  if (Math.abs(r) < 0.05) {
    singularities.push({
      type: 'column-axis',
      severity: 'critical',
      message: 'Wrist is on the base rotation axis (r ≈ 0); tangential velocity vanishes.',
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
