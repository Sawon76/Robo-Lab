import { describe, expect, it } from 'vitest';
import { getKinematics, ROBOT_IDS } from '../../../kinematics/index.js';
import { buildRobotTimeline, evaluateTimeline } from '../taskSequence.js';

describe('Task Sequence & Guided Tour Timeline', () => {
  for (const robotId of ROBOT_IDS) {
    it(`${robotId} builds a valid, limit-safe round-trip timeline across intro and all 18 task steps`, () => {
      const kin = getKinematics(robotId);
      const timeline = buildRobotTimeline(robotId);

      expect(timeline.segments.length).toBe(22); // 1 zoom + 3 joint sweeps + 18 round-trip task steps
      expect(timeline.totalDuration).toBeGreaterThan(25);
      expect(timeline.taskCycleDuration).toBeGreaterThan(15);

      // Sample 140 points along the entire timeline and verify every q is inside joint limits
      // and every frame provides valid un-zoomed full-structure camera coordinates
      const cameraAzimuths = new Set();
      for (let i = 0; i <= 140; i++) {
        const t = (i / 140) * timeline.totalDuration;
        const state = evaluateTimeline(timeline, t);
        const check = kin.checkLimits(state.q);
        expect(check.valid).toBe(true);
        expect(state.zoomIn).toBe(false);
        expect(Array.isArray(state.cameraPos)).toBe(true);
        expect(state.cameraPos).toHaveLength(3);
        expect(state.cameraPos.every((v) => Number.isFinite(v))).toBe(true);
        cameraAzimuths.add(Math.round(Math.atan2(state.cameraPos[0], state.cameraPos[2]) * (180 / Math.PI)));
      }
      expect(cameraAzimuths.size).toBeGreaterThan(5);

      // Verify seamless loop continuity from end of cycle back to taskStartTime
      const startCycle = evaluateTimeline(timeline, timeline.taskStartTime);
      const endCycle = evaluateTimeline(timeline, timeline.totalDuration);
      for (let i = 0; i < 3; i++) {
        expect(Math.abs(startCycle.q[i] - endCycle.q[i])).toBeLessThan(1e-9);
      }
      expect(endCycle.partPos.x).toBeCloseTo(startCycle.partPos.x, 6);
      expect(endCycle.partPos.y).toBeCloseTo(startCycle.partPos.y, 6);
      expect(endCycle.partPos.z).toBeCloseTo(startCycle.partPos.z, 6);
      expect(endCycle.holdingPart).toBe(false);

      // Verify task waypoints are all reachable via IK
      const { qPickAbove, qPick, qPlaceAbove, qPlace } = timeline.waypoints;
      expect(kin.checkLimits(qPickAbove).valid).toBe(true);
      expect(kin.checkLimits(qPick).valid).toBe(true);
      expect(kin.checkLimits(qPlaceAbove).valid).toBe(true);
      expect(kin.checkLimits(qPlace).valid).toBe(true);
    });
  }
});
