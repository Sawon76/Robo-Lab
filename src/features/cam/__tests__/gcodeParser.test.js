import { describe, expect, it } from 'vitest';
import {
  getTimeForLine,
  parseGcodeProgram,
  sampleCamProgramAtTime,
} from '../gcodeParser.js';
import { GCODE_SAMPLES } from '../gcodeSamples.js';

describe('CAM Lab G-code parser & interpolator', () => {
  it('parses all built-in G-code samples cleanly with zero errors', () => {
    for (const sample of GCODE_SAMPLES) {
      const parsed = parseGcodeProgram(sample.code, { mode: sample.mode });
      expect(parsed.valid).toBe(true);
      expect(parsed.errors).toHaveLength(0);
      expect(parsed.segments.length).toBeGreaterThan(0);
      expect(parsed.totalDuration).toBeGreaterThan(0);
      expect(parsed.cutLengthMm).toBeGreaterThan(0);
    }
  });

  it('supports G02/G03 arcs with both I,J offsets and R radii at constant radius', () => {
    const code = `
G21
G90
G00 X-20 Y0 Z5
G01 Z-4 F400
G03 X-20 Y0 I20 J0 F600
G00 X0 Y0 Z5
G01 X20 Y0 Z-4
G02 X0 Y20 R20
`;
    const parsed = parseGcodeProgram(code, { mode: 'router' });
    expect(parsed.valid).toBe(true);

    const g03Segs = parsed.segments.filter((s) => s.gMode === 'G03');
    expect(g03Segs.length).toBeGreaterThan(10);
    // All points along full circle centered at (0,0) should have radius 20 mm
    for (const seg of g03Segs) {
      const rEnd = Math.hypot(seg.endMm.x, seg.endMm.y);
      expect(Math.abs(rEnd - 20)).toBeLessThan(1e-3);
    }

    const g02Segs = parsed.segments.filter((s) => s.gMode === 'G02');
    expect(g02Segs.length).toBeGreaterThan(5);
    // Minor CW arc (R>0) from (20,0) to (0,20) sweeps 90 degrees around (20,20)
    const totalG02Len = g02Segs.reduce((acc, s) => acc + s.lengthMm, 0);
    expect(totalG02Len).toBeCloseTo(0.5 * Math.PI * 20, 0);
  });

  it('converts G20 inches to mm and handles G91 incremental positioning + G28 home', () => {
    const code = `
G20
G90
G00 X0 Y0 Z1
G91
G01 X1 Y0.5 F20
G28
`;
    const parsed = parseGcodeProgram(code, { mode: 'router' });
    expect(parsed.valid).toBe(true);
    const linSeg = parsed.segments.find((s) => s.gMode === 'G01');
    expect(linSeg.endMm.x).toBeCloseTo(25.4, 4);
    expect(linSeg.endMm.y).toBeCloseTo(12.7, 4);

    const last = sampleCamProgramAtTime(parsed, parsed.totalDuration);
    expect(last.posMm.x).toBeCloseTo(0, 4);
    expect(last.posMm.y).toBeCloseTo(0, 4);
  });

  it('reports line-numbered errors for invalid arcs, syntax tokens, and out-of-limit moves', () => {
    const badCode = `
G21
G90
G02 X30 Y0 R5 ; R=5 < chord/2 (15)
G01 X250 Y0 F500 ; Exceeds Cartesian X limit
G01 Z-40 F300 ; Below 24 mm stock
BADWORD123
`;
    const parsed = parseGcodeProgram(badCode, { mode: 'router' });
    expect(parsed.valid).toBe(false);
    expect(parsed.errors.length).toBe(4);
    expect(parsed.errors[0].lineNumber).toBe(4);
    expect(parsed.errors[1].lineNumber).toBe(5);
    expect(parsed.errors[2].lineNumber).toBe(6);
    expect(parsed.errors[3].lineNumber).toBe(7);
  });

  it('looks up line timestamps cleanly for synchronized editor clicking', () => {
    const sample = GCODE_SAMPLES[0];
    const parsed = parseGcodeProgram(sample.code, { mode: sample.mode });
    const firstMotionLine = parsed.lines.find((l) => l.hasMotion);
    expect(firstMotionLine).toBeTruthy();
    const t = getTimeForLine(parsed, firstMotionLine.lineNumber);
    expect(t).toBeTypeOf('number');
    expect(t).toBeGreaterThanOrEqual(0);
  });
});
