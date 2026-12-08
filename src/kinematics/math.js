/**
 * Pure math and Denavit-Hartenberg (DH) utilities for RoboLab kinematics.
 * Coordinate convention: Z axis is vertical up, lengths in metres, angles in degrees at API boundary (radians internally).
 * DH Convention: Standard (Classic) Denavit-Hartenberg:
 *   T_i = R_z(theta_i) * T_z(d_i) * T_x(a_i) * R_x(alpha_i)
 */

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

/** Convert degrees to radians. */
export function degToRad(deg) {
  return deg * DEG_TO_RAD;
}

/** Convert radians to degrees. */
export function radToDeg(rad) {
  return rad * RAD_TO_DEG;
}

/** Clamp a number x to [min, max]. */
export function clamp(x, min, max) {
  return Math.max(min, Math.min(max, x));
}

/** Wrap an angle in radians into (-pi, pi]. */
export function wrapAngleRad(rad) {
  let a = (rad + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  a -= Math.PI;
  if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Wrap an angle in degrees into (-180, 180]. */
export function wrapAngleDeg(deg) {
  let a = (deg + 180) % 360;
  if (a < 0) a += 360;
  a -= 180;
  if (a <= -180) a += 360;
  return a;
}

/** Euclidean distance between two 3D points { x, y, z }. */
export function distance3(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Check if two numbers are equal within epsilon. */
export function approxEqual(a, b, eps = 1e-6) {
  return Math.abs(a - b) <= eps;
}

/** Format tiny near-zero values cleanly as 0 to avoid -0.000 display artifacts. */
export function cleanZero(x, eps = 1e-12) {
  return Math.abs(x) < eps ? 0 : x;
}

/** Create a 4x4 identity matrix (row-major). */
export function mat4Identity() {
  return [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
}

/** Multiply two 4x4 homogeneous matrices: result = A * B. */
export function mat4Multiply(A, B) {
  const out = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      out[r][c] =
        A[r][0] * B[0][c] +
        A[r][1] * B[1][c] +
        A[r][2] * B[2][c] +
        A[r][3] * B[3][c];
    }
  }
  return out;
}

/**
 * Construct a 4x4 homogeneous matrix from an orthonormal basis (xAxis, yAxis, zAxis) and origin.
 * Useful for orienting the base frame Frame 0 relative to the world frame.
 */
export function mat4FromBasis(xAxis, yAxis, zAxis, origin = [0, 0, 0]) {
  return [
    [xAxis[0], yAxis[0], zAxis[0], origin[0]],
    [xAxis[1], yAxis[1], zAxis[1], origin[1]],
    [xAxis[2], yAxis[2], zAxis[2], origin[2]],
    [0, 0, 0, 1],
  ];
}

/**
 * Compute a single Standard Denavit-Hartenberg (Classic DH) link transform:
 *   A_i = R_z(theta) * T_z(d) * T_x(a) * R_x(alpha)
 *
 * Matrix layout:
 *   [ cos(theta)  -sin(theta)*cos(alpha)   sin(theta)*sin(alpha)  a*cos(theta) ]
 *   [ sin(theta)   cos(theta)*cos(alpha)  -cos(theta)*sin(alpha)  a*sin(theta) ]
 *   [     0               sin(alpha)             cos(alpha)             d      ]
 *   [     0                   0                      0                  1      ]
 */
export function mat4FromDH(thetaRad, d, a, alphaRad) {
  const ct = Math.cos(thetaRad);
  const st = Math.sin(thetaRad);
  const ca = Math.cos(alphaRad);
  const sa = Math.sin(alphaRad);

  return [
    [ct, -st * ca, st * sa, a * ct],
    [st, ct * ca, -ct * sa, a * st],
    [0, sa, ca, d],
    [0, 0, 0, 1],
  ];
}

/** Extract the { x, y, z } translation vector from a 4x4 homogeneous matrix. */
export function mat4GetPosition(M) {
  return {
    x: cleanZero(M[0][3]),
    y: cleanZero(M[1][3]),
    z: cleanZero(M[2][3]),
  };
}

/** Extract the origin and unit coordinate axes from a 4x4 homogeneous matrix. */
export function mat4GetAxes(M) {
  return {
    origin: { x: M[0][3], y: M[1][3], z: M[2][3] },
    xAxis: { x: M[0][0], y: M[1][0], z: M[2][0] },
    yAxis: { x: M[0][1], y: M[1][1], z: M[2][1] },
    zAxis: { x: M[0][2], y: M[1][2], z: M[2][2] },
  };
}

/**
 * Multiply a chain of Standard DH rows starting from a base transform T_world_to_0.
 * Each row in dhRows has { thetaDeg, d, a, alphaDeg }.
 * Returns:
 *   - frames: [T_0, T_1, ..., T_n] in world coordinates
 *   - linkMatrices: [A_1, ..., A_n] individual DH transforms
 *   - endEffectorTransform: T_n
 *   - position: { x, y, z } of T_n
 */
export function computeDHChain(baseTransform, dhRows) {
  let current = baseTransform;
  const frames = [current];
  const linkMatrices = [];

  for (const row of dhRows) {
    const thetaRad = degToRad(row.thetaDeg);
    const alphaRad = degToRad(row.alphaDeg);
    const A = mat4FromDH(thetaRad, row.d, row.a, alphaRad);
    linkMatrices.push(A);
    current = mat4Multiply(current, A);
    frames.push(current);
  }

  return {
    frames,
    linkMatrices,
    endEffectorTransform: current,
    position: mat4GetPosition(current),
  };
}

/** Compute the determinant of a 3x3 matrix. */
export function det3x3(J) {
  const [r0, r1, r2] = J;
  return (
    r0[0] * (r1[1] * r2[2] - r1[2] * r2[1]) -
    r0[1] * (r1[0] * r2[2] - r1[2] * r2[0]) +
    r0[2] * (r1[0] * r2[1] - r1[1] * r2[0])
  );
}

/**
 * Yoshikawa manipulability measure sqrt(det(J * J^T)).
 * For a 3x3 positional Jacobian, this equals |det(J)|.
 */
export function manipulabilityIndex(J) {
  return Math.abs(det3x3(J));
}

/**
 * Compute a 3x3 numerical linear-velocity Jacobian using central finite differences.
 * fkPositionRadFn(qRad) takes an array of 3 joint values (radians for R, metres for P)
 * and returns { x, y, z }.
 */
export function numericJacobian(fkPositionRadFn, qRad, eps = 1e-7) {
  const J = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];

  for (let j = 0; j < 3; j++) {
    const qPlus = [...qRad];
    const qMinus = [...qRad];
    qPlus[j] += eps;
    qMinus[j] -= eps;

    const pPlus = fkPositionRadFn(qPlus);
    const pMinus = fkPositionRadFn(qMinus);

    J[0][j] = (pPlus.x - pMinus.x) / (2 * eps);
    J[1][j] = (pPlus.y - pMinus.y) / (2 * eps);
    J[2][j] = (pPlus.z - pMinus.z) / (2 * eps);
  }

  return J;
}

/**
 * Validate a 3-element joint vector q against jointSpecs:
 *   jointSpecs = [{ key, label, unit, min, max }, ...]
 * Uses a tiny boundary tolerance (tol) so floating-point round-trips on limits are accepted
 * and clamped cleanly to [min, max].
 */
export function validateJointLimits(q, jointSpecs, tol = 1e-7) {
  const clamped = [];
  const violations = [];

  for (let i = 0; i < jointSpecs.length; i++) {
    const spec = jointSpecs[i];
    const val = q[i];

    if (!Number.isFinite(val)) {
      violations.push({
        joint: spec.key,
        label: spec.label,
        value: val,
        min: spec.min,
        max: spec.max,
        reason: `${spec.label} is not a finite number`,
      });
      clamped.push(spec.min);
      continue;
    }

    if (val < spec.min - tol) {
      violations.push({
        joint: spec.key,
        label: spec.label,
        value: val,
        min: spec.min,
        max: spec.max,
        reason: `${spec.label} = ${val.toFixed(3)}${spec.unit} is below min ${spec.min}${spec.unit}`,
      });
      clamped.push(val);
    } else if (val > spec.max + tol) {
      violations.push({
        joint: spec.key,
        label: spec.label,
        value: val,
        min: spec.min,
        max: spec.max,
        reason: `${spec.label} = ${val.toFixed(3)}${spec.unit} exceeds max ${spec.max}${spec.unit}`,
      });
      clamped.push(val);
    } else {
      // Within limits (or within tiny floating-point tolerance of the bound)
      clamped.push(cleanZero(clamp(val, spec.min, spec.max)));
    }
  }

  return {
    valid: violations.length === 0,
    clamped,
    violations,
  };
}
