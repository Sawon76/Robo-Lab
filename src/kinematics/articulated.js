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
 * Articulated (RRR) Robot Kinematics
 * Shoulder height h = 0.8 m, Upper arm L1 = 1.0 m, Forearm L2 = 0.85 m.
 * J1 (t1): Waist rotation around Z (degrees)
 * J2 (t2): Shoulder pitch from horizontal plane (degrees)
 * J3 (t3): Relative elbow pitch from upper arm (degrees)
 */

export const SHOULDER_HEIGHT = 0.8;
export const L1 = 1.0;
export const L2 = 0.85;

export const KINEMATICS_META = {
  id: 'articulated',
  name: 'Articulated',
  configuration: 'RRR',
  dof: 3,
  dhConvention: 'Standard DH',
  lengths: { h: SHOULDER_HEIGHT, L1, L2 },
  joints: [
    { key: 't1', label: 'Waist Rotation', symbol: 'θ₁', type: 'R', unit: '°', min: -150, max: 150, home: 0 },
    { key: 't2', label: 'Shoulder Pitch', symbol: 'θ₂', type: 'R', unit: '°', min: 0, max: 120, home: 45 },
    { key: 't3', label: 'Elbow Pitch', symbol: 'θ₃', type: 'R', unit: '°', min: -135, max: -10, home: -65 },
  ],
};

export const LIMITS = KINEMATICS_META.joints.map(({ min, max }) => ({ min, max }));
export const BASE_TRANSFORM = mat4Identity();

/** Check if joint vector [t1Deg, t2Deg, t3Deg] is within physical limits. */
export function checkLimits(q) {
  return validateJointLimits(q, KINEMATICS_META.joints);
}

/** Build Standard DH table for [t1Deg, t2Deg, t3Deg]. */
export function getDHTable(q) {
  const [t1Deg, t2Deg, t3Deg] = q;
  return [
    { joint: 'J1 (θ₁)', type: 'R', thetaDeg: t1Deg, d: SHOULDER_HEIGHT, a: 0, alphaDeg: 90 },
    { joint: 'J2 (θ₂)', type: 'R', thetaDeg: t2Deg, d: 0, a: L1, alphaDeg: 0 },
    { joint: 'J3 (θ₃)', type: 'R', thetaDeg: t3Deg, d: 0, a: L2, alphaDeg: 0 },
  ];
}

/**
 * Forward Kinematics:
 *   rho = L1 * cos(t2) + L2 * cos(t2 + t3)
 *   x = rho * cos(t1)
 *   y = rho * sin(t1)
 *   z = h + L1 * sin(t2) + L2 * sin(t2 + t3)
 */
export function fk(q) {
  const [t1Deg, t2Deg, t3Deg] = q;
  const t1 = degToRad(t1Deg);
  const t2 = degToRad(t2Deg);
  const t3 = degToRad(t3Deg);

  const elbowRho = L1 * Math.cos(t2);
  const elbowZ = SHOULDER_HEIGHT + L1 * Math.sin(t2);

  const rho = elbowRho + L2 * Math.cos(t2 + t3);
  const z = elbowZ + L2 * Math.sin(t2 + t3);

  const c1 = Math.cos(t1);
  const s1 = Math.sin(t1);

  const position = {
    x: cleanZero(rho * c1),
    y: cleanZero(rho * s1),
    z: cleanZero(z),
  };

  const dhTable = getDHTable(q);
  const dhChain = computeDHChain(BASE_TRANSFORM, dhTable);

  return {
    position,
    rho: cleanZero(rho),
    dhTable,
    baseTransform: BASE_TRANSFORM,
    ...dhChain,
    linkPositions: {
      base: { x: 0, y: 0, z: 0 },
      shoulder: { x: 0, y: 0, z: SHOULDER_HEIGHT },
      elbow: {
        x: cleanZero(elbowRho * c1),
        y: cleanZero(elbowRho * s1),
        z: cleanZero(elbowZ),
      },
      wrist: position,
    },
  };
}

/**
 * Inverse Kinematics:
 * Converts 3D target (x, y, z) into planar 2-link IK in (rho, z - h):
 *   Rxy = sqrt(x^2 + y^2), dz = z - h, d = sqrt(Rxy^2 + dz^2)
 * Evaluates all geometric branches:
 *   - Front reach (rho = +Rxy, t1 = atan2(y, x)) with Elbow Up (t3 < 0) and Elbow Down (t3 > 0)
 *   - Reach-over-back (rho = -Rxy, t1 = atan2(y, x) + 180°) with Elbow Up and Elbow Down
 *   - Special singular case when Rxy == 0 (wrist directly over base Z axis: t1 is arbitrary, defaults to 0°).
 */
export function ik(target, options = {}) {
  const dz = target.z - SHOULDER_HEIGHT;
  const Rxy = Math.hypot(target.x, target.y);
  const dSq = Rxy * Rxy + dz * dz;
  const d = Math.sqrt(dSq);

  const maxReach = L1 + L2;
  const minReach = Math.abs(L1 - L2);
  const tol = 1e-7;

  if (d > maxReach + tol) {
    return {
      reachable: false,
      solutions: [],
      rejected: [],
      reasons: [
        `Target distance from shoulder (${d.toFixed(3)} m) exceeds maximum arm reach L1 + L2 = ${maxReach.toFixed(2)} m.`,
      ],
    };
  }

  if (d < minReach - tol) {
    return {
      reachable: false,
      solutions: [],
      rejected: [],
      reasons: [
        `Target distance from shoulder (${d.toFixed(3)} m) is inside the inner dead zone |L1 - L2| = ${minReach.toFixed(2)} m.`,
      ],
    };
  }

  const cosT3 = clamp((dSq - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
  const absT3Rad = Math.acos(cosT3);

  const elbowModes =
    absT3Rad < 1e-9
      ? [{ sign: -1, label: 'Straight Elbow' }]
      : [
          { sign: -1, label: 'Elbow Up' },
          { sign: 1, label: 'Elbow Down' },
        ];

  const radialModes = [];
  if (Rxy < 1e-8) {
    // Singular waist: wrist is directly over the vertical base axis; any t1 in [-150, 150] gives x=0, y=0.
    const defaultT1 =
      typeof options.preferredT1Deg === 'number'
        ? clamp(options.preferredT1Deg, -150, 150)
        : 0;
    radialModes.push({
      rho: 0,
      t1Deg: defaultT1,
      label: 'Over Waist Axis',
      config: 'singular-waist',
      singularWaist: true,
    });
  } else {
    const t1Front = wrapAngleDeg(radToDeg(Math.atan2(target.y, target.x)));
    const t1Back = wrapAngleDeg(t1Front + 180);
    radialModes.push(
      { rho: Rxy, t1Deg: t1Front, label: 'Front', config: 'front', singularWaist: false },
      { rho: -Rxy, t1Deg: t1Back, label: 'Reach Over Back', config: 'back', singularWaist: false }
    );
  }

  const solutions = [];
  const rejected = [];

  for (const rMode of radialModes) {
    for (const eMode of elbowModes) {
      const t3Rad = eMode.sign * absT3Rad;
      const t2Rad =
        Math.atan2(dz, rMode.rho) -
        Math.atan2(L2 * Math.sin(t3Rad), L1 + L2 * Math.cos(t3Rad));

      const t1Deg = cleanZero(rMode.t1Deg);
      const t2Deg = cleanZero(wrapAngleDeg(radToDeg(t2Rad)));
      const t3Deg = cleanZero(wrapAngleDeg(radToDeg(t3Rad)));

      const candidate = [t1Deg, t2Deg, t3Deg];
      const check = checkLimits(candidate);
      const branchLabel = `${rMode.label} · ${eMode.label}`;

      if (check.valid) {
        solutions.push({
          q: check.clamped,
          label: branchLabel,
          branch: {
            config: rMode.config,
            elbow: eMode.sign < 0 ? 'up' : 'down',
            singularWaist: rMode.singularWaist,
          },
        });
      } else {
        rejected.push({
          q: candidate,
          label: branchLabel,
          reasons: check.violations.map((v) => v.reason),
        });
      }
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

  const uniqueReasons = Array.from(
    new Set(rejected.flatMap((r) => r.reasons))
  );
  return {
    reachable: false,
    solutions: [],
    rejected,
    reasons: [
      'Target is geometrically within reach, but all joint branches violate joint limits:',
      ...uniqueReasons,
    ],
  };
}

/**
 * Linear-velocity Jacobian J_v mapping [t1Dot, t2Dot, t3Dot]^T (rad/s) -> [vx, vy, vz]^T (m/s).
 * Determinant = rho * L1 * L2 * sin(t3).
 */
export function jacobian(q) {
  const [t1Deg, t2Deg, t3Deg] = q;
  const t1 = degToRad(t1Deg);
  const t2 = degToRad(t2Deg);
  const t3 = degToRad(t3Deg);

  const c1 = Math.cos(t1);
  const s1 = Math.sin(t1);
  const c2 = Math.cos(t2);
  const s2 = Math.sin(t2);
  const c23 = Math.cos(t2 + t3);
  const s23 = Math.sin(t2 + t3);

  const rho = L1 * c2 + L2 * c23;
  const dRhoDt2 = -(L1 * s2 + L2 * s23);
  const dRhoDt3 = -L2 * s23;
  const dZDt2 = L1 * c2 + L2 * c23;
  const dZDt3 = L2 * c23;

  const matrix = [
    [cleanZero(-rho * s1), cleanZero(dRhoDt2 * c1), cleanZero(dRhoDt3 * c1)],
    [cleanZero(rho * c1), cleanZero(dRhoDt2 * s1), cleanZero(dRhoDt3 * s1)],
    [0, cleanZero(dZDt2), cleanZero(dZDt3)],
  ];

  const determinant = det3x3(matrix);
  const singularities = [];

  if (Math.abs(rho) < 0.05) {
    singularities.push({
      type: 'shoulder-axis',
      severity: Math.abs(rho) < 1e-4 ? 'critical' : 'warning',
      message:
        'Shoulder singularity: wrist is over (or near) the base Z-axis (ρ ≈ 0), where waist rotation t1 loses radial/tangential leverage.',
    });
  }

  if (Math.abs(Math.sin(t3)) < 0.2) {
    singularities.push({
      type: 'elbow-extension',
      severity: Math.abs(Math.sin(t3)) < 0.05 ? 'critical' : 'warning',
      message:
        'Near elbow-extension singularity (θ₃ approaching 0°): upper arm and forearm align, reducing radial reach control.',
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
