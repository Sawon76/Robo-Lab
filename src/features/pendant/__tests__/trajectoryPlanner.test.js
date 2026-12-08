import { describe, expect, it } from 'vitest';
import { getKinematics } from '../../../kinematics/index.js';
import {
  evaluateTimeScaling,
  fitCircle3D,
  getDefaultWaypoints,
  planTrajectory,
} from '../trajectoryPlanner.js';

describe('Teach Pendant Trajectory Planner', () => {
  it('satisfies boundary conditions for trapezoidal, cubic, and quintic profiles', () => {
    for (const profile of ['trapezoidal', 'cubic', 'quintic']) {
      const start = evaluateTimeScaling(profile, 0);
      const mid = evaluateTimeScaling(profile, 0.5);
      const end = evaluateTimeScaling(profile, 1);

      expect(start.s).toBeCloseTo(0, 6);
      expect(end.s).toBeCloseTo(1, 6);
      expect(mid.s).toBeCloseTo(0.5, 6);
      expect(start.sd).toBeCloseTo(0, 6);
      expect(end.sd).toBeCloseTo(0, 6);
    }

    const qStart = evaluateTimeScaling('quintic', 0);
    const qEnd = evaluateTimeScaling('quintic', 1);
    expect(qStart.sdd).toBeCloseTo(0, 6);
    expect(qEnd.sdd).toBeCloseTo(0, 6);
  });

  it('produces straight-line wrist paths for LIN and curved arcs for CIRC', () => {
    const waypoints = getDefaultWaypoints('articulated').slice(0, 3);

    const linPlan = planTrajectory({
      robotId: 'articulated',
      waypoints,
      motionType: 'lin',
      profile: 'cubic',
      segmentDuration: 2.0,
      samplesPerSegment: 20,
    });

    // Check first segment collinearity between W0 and W1
    const p0 = waypoints[0].position;
    const p1 = waypoints[1].position;
    const midSample = linPlan.samples[10];
    const lineVec = { x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z };
    const ptVec = {
      x: midSample.wrist.x - p0.x,
      y: midSample.wrist.y - p0.y,
      z: midSample.wrist.z - p0.z,
    };
    const crossMag = Math.hypot(
      lineVec.y * ptVec.z - lineVec.z * ptVec.y,
      lineVec.z * ptVec.x - lineVec.x * ptVec.z,
      lineVec.x * ptVec.y - lineVec.y * ptVec.x
    );
    expect(crossMag).toBeLessThan(1e-5);

    // Check 3D circle fit constant radius
    const circle = fitCircle3D(
      waypoints[0].position,
      waypoints[1].position,
      waypoints[2].position
    );
    expect(circle.valid).toBe(true);
    for (const s of [0, 0.25, 0.5, 0.75, 1]) {
      const pt = circle.evaluate(s);
      const r = Math.hypot(
        pt.x - circle.center.x,
        pt.y - circle.center.y,
        pt.z - circle.center.z
      );
      expect(r).toBeCloseTo(circle.radius, 5);
    }
  });

  it('flags speed-limit violations and floor collisions accurately', () => {
    const kin = getKinematics('cartesian');
    const fastCrashWps = [
      { id: 'a', name: 'High', q: [-0.8, 0, 1.2], position: kin.fk([-0.8, 0, 1.2]).position },
      { id: 'b', name: 'Too Low', q: [0.8, 0, 0.1], position: kin.fk([0.8, 0, 0.1]).position },
    ];

    const plan = planTrajectory({
      robotId: 'cartesian',
      waypoints: fastCrashWps,
      motionType: 'ptp',
      profile: 'trapezoidal',
      segmentDuration: 0.4,
      samplesPerSegment: 20,
    });

    const types = new Set(plan.flags.map((f) => f.type));
    expect(types.has('speed-limit')).toBe(true);
    expect(types.has('collision')).toBe(true);
    expect(types.has('joint-limit')).toBe(true);
  });
});
