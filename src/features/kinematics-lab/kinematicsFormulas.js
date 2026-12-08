import { getKinematics } from '../../kinematics/index.js';
import { getRobotConfig } from '../../robots/index.js';

function fmt(n, decimals = 3) {
  const clean = Math.abs(n) < 1e-6 ? 0 : n;
  return clean.toFixed(decimals);
}

function fmtSigned(n, decimals = 2) {
  const clean = Math.abs(n) < 1e-6 ? 0 : n;
  return clean < 0 ? `(${clean.toFixed(decimals)})` : clean.toFixed(decimals);
}

/**
 * Formats a 2D numeric matrix (3x3 or 4x4) as a KaTeX bmatrix string.
 */
export function matrixToLatex(mat, decimals = 3) {
  const rows = mat
    .map((row) => row.map((v) => fmt(v, decimals)).join(' & '))
    .join(' \\\\ ');
  return `\\begin{bmatrix} ${rows} \\end{bmatrix}`;
}

/**
 * Builds symbolic and live-substituted KaTeX Forward Kinematics strings for any robot.
 */
export function buildFkLatex(robotId, q) {
  const kin = getKinematics(robotId);
  const { position: p, rho } = kin.fk(q);

  switch (robotId) {
    case 'cartesian': {
      const [x, y, z] = q;
      return {
        symbolic: [
          'x = q_1, \\quad y = q_2, \\quad z = q_3',
        ],
        substituted: [
          `x = ${fmt(x)} \\text{ m}`,
          `y = ${fmt(y)} \\text{ m}`,
          `z = ${fmt(z)} \\text{ m}`,
        ],
      };
    }
    case 'cylindrical': {
      const [theta, z, r] = q;
      const th = fmtSigned(theta, 1);
      return {
        symbolic: [
          'x = r\\cos(\\theta), \\quad y = r\\sin(\\theta), \\quad z = z',
        ],
        substituted: [
          `x = ${fmt(r, 2)}\\cos(${th}^\\circ) = ${fmt(p.x)} \\text{ m}`,
          `y = ${fmt(r, 2)}\\sin(${th}^\\circ) = ${fmt(p.y)} \\text{ m}`,
          `z = ${fmt(z, 2)} \\text{ m}`,
        ],
      };
    }
    case 'spherical': {
      const [theta, phi, r] = q;
      const th = fmtSigned(theta, 1);
      const ph = fmtSigned(phi, 1);
      const h = kin.KINEMATICS_META.lengths.h;
      return {
        symbolic: [
          'x = r\\cos(\\phi)\\cos(\\theta), \\quad y = r\\cos(\\phi)\\sin(\\theta)',
          'z = h + r\\sin(\\phi) \\quad (h = 0.9\\text{ m})',
        ],
        substituted: [
          `x = ${fmt(r, 2)}\\cos(${ph}^\\circ)\\cos(${th}^\\circ) = ${fmt(p.x)} \\text{ m}`,
          `y = ${fmt(r, 2)}\\cos(${ph}^\\circ)\\sin(${th}^\\circ) = ${fmt(p.y)} \\text{ m}`,
          `z = ${h} + ${fmt(r, 2)}\\sin(${ph}^\\circ) = ${fmt(p.z)} \\text{ m}`,
        ],
      };
    }
    case 'articulated': {
      const [t1, t2, t3] = q;
      const { h, L1, L2 } = kin.KINEMATICS_META.lengths;
      const s1 = fmtSigned(t1, 1);
      const s2 = fmtSigned(t2, 1);
      const sum23 = fmtSigned(t2 + t3, 1);
      return {
        symbolic: [
          '\\rho = L_1\\cos(\\theta_2) + L_2\\cos(\\theta_2 + \\theta_3)',
          'x = \\rho\\cos(\\theta_1), \\quad y = \\rho\\sin(\\theta_1), \\quad z = h + L_1\\sin(\\theta_2) + L_2\\sin(\\theta_2 + \\theta_3)',
        ],
        substituted: [
          `\\rho = ${L1}\\cos(${s2}^\\circ) + ${L2}\\cos(${sum23}^\\circ) = ${fmt(rho)} \\text{ m}`,
          `x = ${fmt(rho)}\\cos(${s1}^\\circ) = ${fmt(p.x)} \\text{ m}, \\quad y = ${fmt(rho)}\\sin(${s1}^\\circ) = ${fmt(p.y)} \\text{ m}`,
          `z = ${h} + ${L1}\\sin(${s2}^\\circ) + ${L2}\\sin(${sum23}^\\circ) = ${fmt(p.z)} \\text{ m}`,
        ],
      };
    }
    case 'scara':
    default: {
      const [t1, t2, z] = q;
      const { L1, L2 } = kin.KINEMATICS_META.lengths;
      const s1 = fmtSigned(t1, 1);
      const sum12 = fmtSigned(t1 + t2, 1);
      return {
        symbolic: [
          'x = L_1\\cos(\\theta_1) + L_2\\cos(\\theta_1 + \\theta_2), \\quad y = L_1\\sin(\\theta_1) + L_2\\sin(\\theta_1 + \\theta_2), \\quad z = z',
        ],
        substituted: [
          `x = ${L1}\\cos(${s1}^\\circ) + ${L2}\\cos(${sum12}^\\circ) = ${fmt(p.x)} \\text{ m}`,
          `y = ${L1}\\sin(${s1}^\\circ) + ${L2}\\sin(${sum12}^\\circ) = ${fmt(p.y)} \\text{ m}`,
          `z = ${fmt(z, 2)} \\text{ m}`,
        ],
      };
    }
  }
}

/**
 * Gruebler-Kutzbach spatial DOF breakdown for each 3-axis robot.
 */
export function getDofExplanation(robotId) {
  const config = getRobotConfig(robotId);
  const jointChain = config.joints
    .map((j, i) => `J${i + 1}: ${j.label} (${j.type === 'R' ? '1-DOF Revolute' : '1-DOF Prismatic'})`)
    .join(' · ');

  return {
    formulaLatex: 'M = 6(N - 1 - J) + \\sum_{i=1}^{J} f_i = 6(4 - 1 - 3) + (1 + 1 + 1) = 3',
    linksN: 4,
    jointsJ: 3,
    dof: 3,
    configuration: config.configuration,
    jointChain,
    summary:
      'Counting the grounded base (1) plus 3 moving links gives N = 4 rigid bodies connected by J = 3 single-axis joints (each contributing f_i = 1 DOF). All 3 independent DOF position the wrist (x, y, z) in 3D space, while the gripper remains vertically oriented by design.',
  };
}

/**
 * Curated IK target presets (multi-branch, singularity, out-of-reach) for each robot.
 */
export function getIkPresets(robotId) {
  switch (robotId) {
    case 'cartesian':
      return [
        { label: 'Center Nominal', target: { x: 0, y: 0, z: 0.9 } },
        { label: 'Front Corner', target: { x: 0.75, y: -0.55, z: 0.5 } },
        { label: 'Out of Reach (X = 1.35)', target: { x: 1.35, y: 0.2, z: 0.9 } },
      ];
    case 'cylindrical':
      return [
        { label: 'Radial Nominal', target: { x: 1.0, y: 0.0, z: 0.9 } },
        { label: 'Rotated Sector', target: { x: -0.7, y: 0.95, z: 1.25 } },
        { label: 'Inner Dead Zone (r = 0.35)', target: { x: 0.25, y: 0.25, z: 0.9 } },
      ];
    case 'spherical':
      return [
        { label: 'Nominal Elevated', target: { x: 1.03, y: 0.0, z: 1.28 } },
        { label: 'Low Side Reach', target: { x: 0.45, y: -1.15, z: 0.6 } },
        { label: 'Overhead Singularity (x=0, y=0)', target: { x: 0, y: 0, z: 1.8 } },
      ];
    case 'articulated':
      return [
        { label: 'Multi-Branch (Front + Back)', target: { x: -0.15, y: 0.3, z: 1.7 } },
        { label: 'Nominal Front', target: { x: 1.25, y: 0.45, z: 1.15 } },
        { label: 'Out of Reach (d > 1.85)', target: { x: 1.65, y: 1.1, z: 1.4 } },
      ];
    case 'scara':
    default:
      return [
        { label: 'Dual Left & Right Arm', target: { x: 1.15, y: 0.35, z: 0.6 } },
        { label: 'Straight Elbow (r = 1.75)', target: { x: 1.75, y: 0.0, z: 0.6 } },
        { label: 'Inner Dead Zone (r = 0.15)', target: { x: 0.12, y: 0.09, z: 0.6 } },
      ];
  }
}

/**
 * Curated joint poses demonstrating singularities (det(Jv) -> 0) vs healthy manipulability.
 */
export function getSingularityTestPoses(robotId) {
  switch (robotId) {
    case 'cartesian':
      return [
        { label: 'Home (Constant J_v = I)', q: [0, 0, 0.9] },
      ];
    case 'cylindrical':
      return [
        { label: 'Inner r = 0.60 m (Low leverage)', q: [0, 0.9, 0.6] },
        { label: 'Outer r = 1.60 m (Max leverage)', q: [0, 0.9, 1.6] },
      ];
    case 'spherical':
      return [
        { label: 'Horizontal φ = 0° (Best cos φ)', q: [0, 0, 1.2] },
        { label: 'High Elevation φ = 60°', q: [0, 60, 0.7] },
      ];
    case 'articulated':
      return [
        { label: 'Near Straight Elbow (θ₃ = -10°)', q: [0, 35, -10] },
        { label: 'Wrist Over Base Axis (ρ ≈ 0)', q: [0, 95, -99.7] },
        { label: 'Healthy Mid-Reach', q: [0, 45, -65] },
      ];
    case 'scara':
    default:
      return [
        { label: 'Straight Elbow Singularity (θ₂ = 0°)', q: [15, 0, 0.6] },
        { label: 'Healthy Elbow (θ₂ = -90°)', q: [25, -90, 0.6] },
      ];
  }
}
