import {
  cleanZero,
  computeDHChain,
  det3x3,
  manipulabilityIndex,
  mat4FromBasis,
  validateJointLimits,
} from './math.js';

/**
 * Cartesian (PPP) Robot Kinematics
 * Three mutually perpendicular prismatic axes: X, Y, Z.
 * Wrist position = (x, y, z) directly in world metres (Z up).
 */

export const KINEMATICS_META = {
  id: 'cartesian',
  name: 'Cartesian',
  configuration: 'PPP',
  dof: 3,
  dhConvention: 'Standard DH',
  lengths: {},
  joints: [
    { key: 'x', label: 'X Axis', symbol: 'x', type: 'P', unit: 'm', min: -1.0, max: 1.0, home: 0.0 },
    { key: 'y', label: 'Y Axis', symbol: 'y', type: 'P', unit: 'm', min: -0.8, max: 0.8, home: 0.0 },
    { key: 'z', label: 'Z Axis', symbol: 'z', type: 'P', unit: 'm', min: 0.25, max: 1.6, home: 0.9 },
  ],
};

export const LIMITS = KINEMATICS_META.joints.map(({ min, max }) => ({ min, max }));

/**
 * Base transform T_world_to_0 so that DH joint axis Z_0 points along world +X,
 * X_0 points along world +Y, and Y_0 points along world +Z (right-handed).
 */
export const BASE_TRANSFORM = mat4FromBasis([0, 1, 0], [0, 0, 1], [1, 0, 0], [0, 0, 0]);

/** Check if joint vector [x, y, z] is within physical limits. */
export function checkLimits(q) {
  return validateJointLimits(q, KINEMATICS_META.joints);
}

/** Build the Standard DH parameter table for joint values [x, y, z]. */
export function getDHTable(q) {
  const [x, y, z] = q;
  return [
    { joint: 'J1 (X)', type: 'P', thetaDeg: 90, d: x, a: 0, alphaDeg: 90 },
    { joint: 'J2 (Y)', type: 'P', thetaDeg: 90, d: y, a: 0, alphaDeg: 90 },
    { joint: 'J3 (Z)', type: 'P', thetaDeg: 0, d: z, a: 0, alphaDeg: 0 },
  ];
}

/**
 * Forward Kinematics: maps joint coordinates [x, y, z] (metres) to wrist point (x, y, z).
 */
export function fk(q) {
  const [x, y, z] = q;
  const dhTable = getDHTable(q);
  const dhChain = computeDHChain(BASE_TRANSFORM, dhTable);

  const position = {
    x: cleanZero(x),
    y: cleanZero(y),
    z: cleanZero(z),
  };

  return {
    position,
    dhTable,
    baseTransform: BASE_TRANSFORM,
    ...dhChain,
    linkPositions: {
      base: { x: 0, y: 0, z: 0 },
      carriageX: { x: position.x, y: 0, z: 1.6 },
      carriageY: { x: position.x, y: position.y, z: 1.6 },
      wrist: position,
    },
  };
}

/**
 * Inverse Kinematics: for a Cartesian robot, joint values equal target coordinates directly.
 */
export function ik(target) {
  const candidate = [target.x, target.y, target.z];
  const check = checkLimits(candidate);

  if (check.valid) {
    return {
      reachable: true,
      solutions: [
        {
          q: check.clamped,
          label: 'Direct Cartesian',
          branch: { config: 'direct' },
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
    rejected: [
      {
        q: candidate,
        label: 'Direct Cartesian',
        reasons,
      },
    ],
    reasons,
  };
}

/**
 * Linear-velocity Jacobian J_v mapping [xdot, ydot, zdot]^T -> [vx, vy, vz]^T.
 * For a Cartesian PPP machine, J_v is always the 3x3 identity matrix (no singularities).
 */
export function jacobian() {
  const matrix = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const determinant = det3x3(matrix);

  return {
    matrix,
    determinant,
    manipulability: manipulabilityIndex(matrix),
    singularities: [],
  };
}

/** Convenience check returning whether a target { x, y, z } is reachable. */
export function isReachable(target) {
  return ik(target).reachable;
}
