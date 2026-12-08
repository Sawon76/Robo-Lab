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
 * Spherical / Polar (RRP) Robot Kinematics
 * Shoulder pivot height h = 0.9 m.
 * J1: Base waist rotation theta around Z (degrees)
 * J2: Shoulder elevation angle phi above horizontal (degrees)
 * J3: Telescoping boom radius r from shoulder pivot (metres)
 */

export const SHOULDER_HEIGHT = 0.9;

export const KINEMATICS_META = {
  id: 'spherical',
  name: 'Spherical',
  configuration: 'RRP',
  dof: 3,
  dhConvention: 'Standard DH',
  lengths: { h: SHOULDER_HEIGHT },
  joints: [
    { key: 'theta', label: 'Base Rotation', symbol: 'θ', type: 'R', unit: '°', min: -150, max: 150, home: 0 },
    { key: 'phi', label: 'Elevation', symbol: 'φ', type: 'R', unit: '°', min: -25, max: 60, home: 20 },
    { key: 'r', label: 'Boom Extension', symbol: 'r', type: 'P', unit: 'm', min: 0.7, max: 1.7, home: 1.1 },
  ],
};

export const LIMITS = KINEMATICS_META.joints.map(({ min, max }) => ({ min, max }));
export const BASE_TRANSFORM = mat4Identity();

/** Check if joint vector [thetaDeg, phiDeg, r] is within physical limits. */
export function checkLimits(q) {
  return validateJointLimits(q, KINEMATICS_META.joints);
}

/** Build Standard DH table for [thetaDeg, phiDeg, r]. */
export function getDHTable(q) {
  const [thetaDeg, phiDeg, r] = q;
  return [
    { joint: 'J1 (θ)', type: 'R', thetaDeg, d: SHOULDER_HEIGHT, a: 0, alphaDeg: 90 },
    { joint: 'J2 (φ)', type: 'R', thetaDeg: phiDeg + 90, d: 0, a: 0, alphaDeg: 90 },
    { joint: 'J3 (r)', type: 'P', thetaDeg: 0, d: r, a: 0, alphaDeg: 0 },
  ];
}

/**
 * Forward Kinematics:
 *   x = r * cos(phi) * cos(theta)
 *   y = r * cos(phi) * sin(theta)
 *   z = h + r * sin(phi)
 */
export function fk(q) {
  const [thetaDeg, phiDeg, r] = q;
  const theta = degToRad(thetaDeg);
  const phi = degToRad(phiDeg);

  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const position = {
    x: cleanZero(r * cosPhi * Math.cos(theta)),
    y: cleanZero(r * cosPhi * Math.sin(theta)),
    z: cleanZero(SHOULDER_HEIGHT + r * sinPhi),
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
      shoulder: { x: 0, y: 0, z: SHOULDER_HEIGHT },
      wrist: position,
    },
  };
}

/**
 * Inverse Kinematics:
 *   dz = z - h
 *   rho = sqrt(x^2 + y^2)
 *   r = sqrt(rho^2 + dz^2)
 * Evaluates both the front branch (phi in [-90, 90]) and the theoretical reach-over-back
 * branch (theta + 180°, 180° - phi), rejecting branches outside joint limits.
 */
export function ik(target) {
  const dz = target.z - SHOULDER_HEIGHT;
  const rho = Math.hypot(target.x, target.y);
  const r = Math.hypot(rho, dz);

  // Target coincides with the shoulder pivot itself
  if (r < 1e-9) {
    const reasons = [
      `Target is at the shoulder pivot (0, 0, ${SHOULDER_HEIGHT} m), inside minimum extension r = 0.7 m.`,
    ];
    return {
      reachable: false,
      solutions: [],
      rejected: [{ q: [0, 0, 0], label: 'Front Reach', reasons }],
      reasons,
    };
  }

  // Target lies directly above or below the shoulder Z axis (overhead/underhead pole)
  if (rho < 1e-9) {
    const phiDeg = dz >= 0 ? 90 : -90;
    const candidate = [0, phiDeg, r];
    const check = checkLimits(candidate);
    const reasons = [
      `Target lies on the vertical waist axis (overhead/underhead singularity), requiring elevation φ = ${phiDeg}°, outside [-25°, 60°].`,
      ...check.violations.filter((v) => v.joint !== 'phi').map((v) => v.reason),
    ];
    return {
      reachable: false,
      solutions: [],
      rejected: [{ q: candidate, label: 'Overhead Axis', reasons }],
      reasons,
    };
  }

  const thetaFront = wrapAngleDeg(radToDeg(Math.atan2(target.y, target.x)));
  const phiFront = radToDeg(Math.atan2(dz, rho));

  const thetaBack = wrapAngleDeg(thetaFront + 180);
  const phiBack = wrapAngleDeg(180 - phiFront);

  const candidates = [
    {
      q: [cleanZero(thetaFront), cleanZero(phiFront), r],
      label: 'Front Reach',
      branch: { config: 'front' },
    },
    {
      q: [cleanZero(thetaBack), cleanZero(phiBack), r],
      label: 'Reach Over Back',
      branch: { config: 'back' },
    },
  ];

  const solutions = [];
  const rejected = [];

  for (const cand of candidates) {
    const check = checkLimits(cand.q);
    if (check.valid) {
      solutions.push({
        q: check.clamped,
        label: cand.label,
        branch: cand.branch,
      });
    } else {
      rejected.push({
        q: cand.q,
        label: cand.label,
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

  // Build concise explanation of why the front branch failed
  const primaryReasons = rejected[0]?.reasons || ['Target is outside spherical workspace limits.'];
  return {
    reachable: false,
    solutions: [],
    rejected,
    reasons: primaryReasons,
  };
}

/**
 * Linear-velocity Jacobian J_v mapping [thetaDot, phiDot, rDot]^T -> [vx, vy, vz]^T:
 *   [ -r*cos(phi)*sin(theta)   -r*sin(phi)*cos(theta)   cos(phi)*cos(theta) ]
 *   [  r*cos(phi)*cos(theta)   -r*sin(phi)*sin(theta)   cos(phi)*sin(theta) ]
 *   [           0                    r*cos(phi)                sin(phi)     ]
 * Determinant = r^2 * cos(phi).
 */
export function jacobian(q) {
  const [thetaDeg, phiDeg, r] = q;
  const theta = degToRad(thetaDeg);
  const phi = degToRad(phiDeg);

  const ct = Math.cos(theta);
  const st = Math.sin(theta);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);

  const matrix = [
    [cleanZero(-r * cp * st), cleanZero(-r * sp * ct), cleanZero(cp * ct)],
    [cleanZero(r * cp * ct), cleanZero(-r * sp * st), cleanZero(cp * st)],
    [0, cleanZero(r * cp), cleanZero(sp)],
  ];

  const determinant = det3x3(matrix);
  const singularities = [];

  if (Math.abs(cp) < 0.08) {
    singularities.push({
      type: 'overhead-pole',
      severity: 'critical',
      message: 'Boom is nearly vertical (φ ≈ ±90°), causing waist rotation singularity.',
    });
  }
  if (Math.abs(r) < 0.05) {
    singularities.push({
      type: 'shoulder-origin',
      severity: 'critical',
      message: 'Boom extension r ≈ 0 places the wrist at the shoulder pivot.',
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
