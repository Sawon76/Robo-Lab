import { describe, expect, it } from 'vitest';
import {
  ROBOT_IDS,
  articulated,
  cartesian,
  cylindrical,
  getKinematics,
  scara,
  spherical,
} from '../index.js';
import {
  degToRad,
  distance3,
  mat4GetPosition,
  numericJacobian,
} from '../math.js';

/**
 * Deterministic seeded PRNG (Mulberry32) so all 500-sample randomized tests are reproducible.
 */
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleJoint(rng, joint) {
  return joint.min + rng() * (joint.max - joint.min);
}

describe('RoboLab Kinematics — Core Round-Trip, DH Chain & Jacobian Verification', () => {
  for (const robotId of ROBOT_IDS) {
    const mod = getKinematics(robotId);
    const { KINEMATICS_META, fk, ik, jacobian, checkLimits } = mod;

    describe(`${KINEMATICS_META.name} (${KINEMATICS_META.configuration})`, () => {
      it('satisfies fk(ik(fk(q))) == fk(q) within 1e-6 for 500 random valid joint sets', () => {
        const rng = createRng(1000 + ROBOT_IDS.indexOf(robotId) * 97);

        for (let i = 0; i < 500; i++) {
          const q = KINEMATICS_META.joints.map((j) => sampleJoint(rng, j));
          expect(checkLimits(q).valid).toBe(true);

          const fkOut = fk(q);
          const ikOut = ik(fkOut.position);

          expect(ikOut.reachable).toBe(true);
          expect(ikOut.solutions.length).toBeGreaterThanOrEqual(1);

          for (const sol of ikOut.solutions) {
            expect(checkLimits(sol.q).valid).toBe(true);
            const roundTripPos = fk(sol.q).position;
            const err = distance3(roundTripPos, fkOut.position);
            expect(err).toBeLessThan(1e-6);
          }
        }
      });

      it('matches Standard DH matrix chain product against fk(q) within 1e-9 for 100 random joint sets', () => {
        const rng = createRng(2000 + ROBOT_IDS.indexOf(robotId) * 131);

        for (let i = 0; i < 100; i++) {
          const q = KINEMATICS_META.joints.map((j) => sampleJoint(rng, j));
          const fkOut = fk(q);
          const dhPos = mat4GetPosition(fkOut.endEffectorTransform);
          expect(distance3(dhPos, fkOut.position)).toBeLessThan(1e-9);
          expect(fkOut.frames.length).toBe(4);
        }
      });

      it('matches analytical Jacobian against central finite differences within 1e-6 for 100 random joint sets', () => {
        const rng = createRng(3000 + ROBOT_IDS.indexOf(robotId) * 173);

        const fkFromMixedUnits = (qMixed) => {
          const qInput = qMixed.map((val, idx) =>
            KINEMATICS_META.joints[idx].type === 'R' ? (val * 180) / Math.PI : val
          );
          return fk(qInput).position;
        };

        for (let i = 0; i < 100; i++) {
          const q = KINEMATICS_META.joints.map((j) => sampleJoint(rng, j));
          const qMixed = q.map((val, idx) =>
            KINEMATICS_META.joints[idx].type === 'R' ? degToRad(val) : val
          );

          const Jnum = numericJacobian(fkFromMixedUnits, qMixed, 1e-7);
          const Jana = jacobian(q).matrix;

          for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) {
              expect(Math.abs(Jana[r][c] - Jnum[r][c])).toBeLessThan(1e-6);
            }
          }
        }
      });
    });
  }
});

describe('RoboLab Kinematics — Multi-Branch IK, Joint Limits, Singularities & Unreachable Explanations', () => {
  it('Cartesian rejects out-of-range axes with clear explanations', () => {
    const res = cartesian.ik({ x: 1.4, y: -0.9, z: 0.1 });
    expect(res.reachable).toBe(false);
    expect(res.solutions).toHaveLength(0);
    expect(res.reasons.length).toBe(3);
  });

  it('Cylindrical rejects central column r=0 and rear dead sector |theta| > 150°', () => {
    const onAxis = cylindrical.ik({ x: 0, y: 0, z: 0.9 });
    expect(onAxis.reachable).toBe(false);
    expect(onAxis.reasons[0]).toMatch(/column/i);

    const rearDeadZone = cylindrical.ik({ x: -1.0, y: 0.0, z: 0.9 }); // theta = 180°
    expect(rearDeadZone.reachable).toBe(false);
    expect(rearDeadZone.reasons[0]).toMatch(/exceeds max 150/i);
  });

  it('Spherical rejects overhead pole and reach-over-back branch outside phi limits', () => {
    const reachableTarget = spherical.fk([30, 15, 1.2]).position;
    const ikRes = spherical.ik(reachableTarget);
    expect(ikRes.reachable).toBe(true);
    expect(ikRes.solutions).toHaveLength(1);
    expect(ikRes.rejected).toHaveLength(1);
    expect(ikRes.rejected[0].label).toBe('Reach Over Back');

    const overhead = spherical.ik({ x: 0, y: 0, z: 2.0 });
    expect(overhead.reachable).toBe(false);
    expect(overhead.reasons[0]).toMatch(/vertical waist axis/i);
  });

  it('Articulated returns both Front and Reach-Over-Back solutions when both are within limits', () => {
    // t1 = 30, t2 = 110, t3 = -15 produces negative rho (-0.416) reachable from both Front (t1=-150) and Back (t1=30)
    const target = articulated.fk([30, 110, -15]).position;
    const ikRes = articulated.ik(target);

    expect(ikRes.reachable).toBe(true);
    expect(ikRes.solutions.length).toBe(2);
    const labels = ikRes.solutions.map((s) => s.label);
    expect(labels.some((l) => l.includes('Front'))).toBe(true);
    expect(labels.some((l) => l.includes('Reach Over Back'))).toBe(true);
    // Elbow down branches must be rejected since t3 > 0 violates [-135, -10]
    expect(ikRes.rejected.some((r) => r.label.includes('Elbow Down'))).toBe(true);
  });

  it('Articulated detects wrist-over-base-axis singularity (rho = 0) and still solves IK', () => {
    // Find t2 where L1*cos(t2) + L2*cos(t2 + t3) = 0 with t3 = -20°
    // cos(t2) + 0.85*(cos(t2)cos(-20) - sin(t2)sin(-20)) = 0
    const t3 = -20;
    const t3r = degToRad(t3);
    const a = 1 + 0.85 * Math.cos(t3r);
    const b = -0.85 * Math.sin(t3r);
    const t2 = (Math.atan2(a, -b) * 180) / Math.PI; // ~99.18° where rho == 0

    const qSingular = [45, t2, t3];
    const fkPos = articulated.fk(qSingular).position;
    expect(Math.hypot(fkPos.x, fkPos.y)).toBeLessThan(1e-9);

    const jac = articulated.jacobian(qSingular);
    expect(Math.abs(jac.determinant)).toBeLessThan(1e-9);
    expect(jac.singularities.some((s) => s.type === 'shoulder-axis')).toBe(true);

    const ikRes = articulated.ik(fkPos);
    expect(ikRes.reachable).toBe(true);
    expect(distance3(articulated.fk(ikRes.solutions[0].q).position, fkPos)).toBeLessThan(1e-6);
  });

  it('Articulated explains unreachable outer targets clearly', () => {
    const res = articulated.ik({ x: 2.0, y: 0, z: 0.8 });
    expect(res.reachable).toBe(false);
    expect(res.reasons[0]).toMatch(/exceeds maximum arm reach/i);
  });

  it('SCARA returns both Left-Arm and Right-Arm solutions, handles t2=0 boundary, and flags singularity', () => {
    const target = scara.fk([20, -45, 0.5]).position;
    const ikRes = scara.ik(target);
    expect(ikRes.reachable).toBe(true);
    expect(ikRes.solutions.length).toBe(2);

    // Straight elbow t2 = 0
    const straightPos = scara.fk([15, 0, 0.6]).position;
    const straightIk = scara.ik(straightPos);
    expect(straightIk.reachable).toBe(true);
    expect(straightIk.solutions.length).toBe(1);
    expect(distance3(scara.fk(straightIk.solutions[0].q).position, straightPos)).toBeLessThan(1e-6);

    const straightJac = scara.jacobian([15, 0, 0.6]);
    expect(Math.abs(straightJac.determinant)).toBeLessThan(1e-9);
    expect(straightJac.singularities.some((s) => s.type === 'straight-elbow')).toBe(true);
  });
});
