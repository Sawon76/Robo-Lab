import { checkLimits } from '../../kinematics/cartesian.js';

/**
 * Pure G-code parser and 2.5D CAM motion segmenter for the RoboLab Cartesian gantry.
 *
 * Coordinate convention:
 * - G-code units: mm (G21 default) or inches (G20 -> 25.4 mm/in).
 * - Stock / Print Bed centered at (X = 0, Y = 0) in XY.
 * - CNC Router: Z = 0 is the TOP surface of the 24 mm thick stock (cuts at Z < 0).
 * - 3D Printer: Z = 0 is the TOP surface of the heated build plate (prints at Z > 0).
 */
export const MM_TO_WORLD = 0.006; // 160 mm stock -> 0.96 m wide inside the 2.0 m Cartesian gantry
export const STOCK_SIZE_MM = { x: 160, y: 120, z: 24 };
export const WORLD_TABLE_Z = 0.14;
export const WORLD_STOCK_TOP_Z = WORLD_TABLE_Z + STOCK_SIZE_MM.z * MM_TO_WORLD; // 0.284 m
export const WORLD_BED_Z = 0.2;
export const TOOL_TIP_DROP = 0.2; // Distance from Cartesian wrist.z down to tool tip
export const DEFAULT_RAPID_FEED_MM_MIN = 3000;
export const DEFAULT_CUT_FEED_MM_MIN = 800;

export function gcodeToWorldTip(posMm, mode = 'router') {
  const baseZ = mode === 'printer' ? WORLD_BED_Z : WORLD_STOCK_TOP_Z;
  return {
    x: posMm.x * MM_TO_WORLD,
    y: posMm.y * MM_TO_WORLD,
    z: baseZ + posMm.z * MM_TO_WORLD,
  };
}

export function worldTipToWristQ(tip) {
  return [tip.x, tip.y, tip.z + TOOL_TIP_DROP];
}

function stripCommentsAndLineNumber(rawLine) {
  // Remove semicolon comments
  let s = rawLine.split(';')[0];
  // Remove inline parenthesis comments
  s = s.replace(/\([^)]*\)/g, ' ');
  s = s.trim().toUpperCase();
  if (!s) return '';
  // Strip optional leading N<digits> block number
  s = s.replace(/^N\d+\s*/, '');
  return s.trim();
}

function tokenizeWords(cleanLine) {
  const tokens = [];
  const errors = [];
  const parts = cleanLine.split(/\s+/).filter(Boolean);
  for (const part of parts) {
    const match = /^([A-Z])(.+)$/.exec(part);
    if (!match) {
      errors.push(`Unrecognized token "${part}". Expected word like G01, X10, Y-20, or F500.`);
      continue;
    }
    const letter = match[1];
    const num = Number(match[2]);
    if (!Number.isFinite(num)) {
      errors.push(`Invalid numeric value in "${part}".`);
      continue;
    }
    tokens.push({ letter, value: num, raw: part });
  }
  return { tokens, errors };
}

function normalizePositiveAngle(rad) {
  let a = rad % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a;
}

/**
 * Sample a G02 (CW) or G03 (CCW) circular/helical arc in XY plane using either I,J or R.
 */
function sampleArcPoints({ start, end, words, isCW }) {
  const hasI = 'I' in words;
  const hasJ = 'J' in words;
  const hasR = 'R' in words;

  if (!hasI && !hasJ && !hasR) {
    return {
      error: `Arc move (${isCW ? 'G02' : 'G03'}) requires center offsets (I, J) or radius (R).`,
      points: null,
    };
  }

  let cx = 0;
  let cy = 0;
  let radius = 0;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);

  if (hasI || hasJ) {
    const iVal = words.I || 0;
    const jVal = words.J || 0;
    cx = start.x + iVal;
    cy = start.y + jVal;
    radius = Math.hypot(iVal, jVal);
    if (radius < 1e-4) {
      return { error: 'Arc center offset (I, J) produces zero radius.', points: null };
    }
    const rEnd = Math.hypot(end.x - cx, end.y - cy);
    if (Math.abs(radius - rEnd) > 0.75) {
      return {
        error: `Arc endpoints inconsistent with I/J center (start r=${radius.toFixed(2)} mm vs end r=${rEnd.toFixed(2)} mm).`,
        points: null,
      };
    }
  } else {
    const rSigned = words.R;
    radius = Math.abs(rSigned);
    if (radius < 1e-4) {
      return { error: 'Arc radius R must be non-zero.', points: null };
    }
    if (chord < 1e-4) {
      return {
        error: 'Full-circle arcs cannot use R syntax; specify I and J center offsets instead.',
        points: null,
      };
    }
    if (2 * radius < chord - 0.05) {
      return {
        error: `Arc radius R=${radius.toFixed(2)} mm is smaller than half the chord (${(chord / 2).toFixed(2)} mm).`,
        points: null,
      };
    }
    const halfChord = chord / 2;
    const h = Math.sqrt(Math.max(0, radius * radius - halfChord * halfChord));
    const mx = (start.x + end.x) / 2;
    const my = (start.y + end.y) / 2;
    // Unit normal perpendicular to chord (left of start->end)
    const nx = -dy / chord;
    const ny = dx / chord;

    // For CCW (G03) minor arc (<180deg, R>0), center is to the LEFT (+normal).
    // For CW (G02) minor arc (<180deg, R>0), center is to the RIGHT (-normal).
    // Negative R selects the major (>180deg) arc (flipped sign).
    const minorSign = isCW ? -1 : 1;
    const sign = rSigned >= 0 ? minorSign : -minorSign;
    cx = mx + sign * h * nx;
    cy = my + sign * h * ny;
  }

  const startAngle = Math.atan2(start.y - cy, start.x - cx);
  const endAngle = Math.atan2(end.y - cy, end.x - cx);

  let sweep;
  if (chord < 1e-4) {
    // Full circle
    sweep = isCW ? -2 * Math.PI : 2 * Math.PI;
  } else if (isCW) {
    let delta = normalizePositiveAngle(startAngle - endAngle);
    if (delta < 1e-6) delta = 2 * Math.PI;
    sweep = -delta;
  } else {
    let delta = normalizePositiveAngle(endAngle - startAngle);
    if (delta < 1e-6) delta = 2 * Math.PI;
    sweep = delta;
  }

  const steps = Math.max(8, Math.min(72, Math.ceil((Math.abs(sweep) * 180) / Math.PI / 6)));
  const points = [];
  for (let s = 1; s <= steps; s++) {
    const frac = s / steps;
    const ang = startAngle + sweep * frac;
    points.push({
      x: cx + radius * Math.cos(ang),
      y: cy + radius * Math.sin(ang),
      z: start.z + (end.z - start.z) * frac,
    });
  }

  return {
    error: null,
    points,
    arcLengthMm: radius * Math.abs(sweep),
  };
}

function validateTipTarget(posMm, mode, lineNumber) {
  const tip = gcodeToWorldTip(posMm, mode);
  const q = worldTipToWristQ(tip);
  const limitCheck = checkLimits(q);
  if (!limitCheck.valid) {
    return {
      ok: false,
      error: `Line ${lineNumber}: (${posMm.x.toFixed(1)}, ${posMm.y.toFixed(1)}, ${posMm.z.toFixed(1)}) mm exceeds Cartesian travel limits (${limitCheck.violations[0].reason}).`,
      tip,
      q,
    };
  }

  if (mode === 'router' && posMm.z < -STOCK_SIZE_MM.z - 0.5) {
    return {
      ok: false,
      error: `Line ${lineNumber}: Z=${posMm.z.toFixed(1)} mm plunges below the ${STOCK_SIZE_MM.z} mm stock into the worktable.`,
      tip,
      q,
    };
  }

  if (mode === 'printer' && posMm.z < -0.1) {
    return {
      ok: false,
      error: `Line ${lineNumber}: Z=${posMm.z.toFixed(1)} mm crashes below the heated print bed (Z=0).`,
      tip,
      q,
    };
  }

  return { ok: true, tip, q };
}

/**
 * Parse raw G-code text into sampled 3D segments, line diagnostics, and time/length metrics.
 */
export function parseGcodeProgram(code, { mode = 'router' } = {}) {
  const rawLines = String(code || '').split(/\r?\n/);

  let motionMode = 0; // 0 = G00, 1 = G01, 2 = G02, 3 = G03
  let unitScale = 1; // 1 = mm (G21), 25.4 = inch (G20)
  let positioning = 'G90'; // 'G90' absolute | 'G91' incremental
  let plane = 'G17';
  let feedMmMin = DEFAULT_CUT_FEED_MM_MIN;
  let spindleOn = false;
  let ePos = 0;

  let curPos = { x: 0, y: 0, z: mode === 'printer' ? 12 : 15 };
  let elapsedTime = 0;
  let rapidLengthMm = 0;
  let cutLengthMm = 0;

  const segments = [];
  const errors = [];
  const lines = [];

  for (let i = 0; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const raw = rawLines[i];
    const clean = stripCommentsAndLineNumber(raw);

    const lineRecord = {
      lineNumber,
      raw,
      clean,
      hasMotion: false,
      error: null,
    };

    if (!clean) {
      lines.push(lineRecord);
      continue;
    }

    const { tokens, errors: tokenErrors } = tokenizeWords(clean);
    if (tokenErrors.length > 0) {
      const msg = `Line ${lineNumber}: ${tokenErrors[0]}`;
      errors.push({ lineNumber, message: msg });
      lineRecord.error = msg;
      lines.push(lineRecord);
      continue;
    }

    const words = {};
    let isHomeCmd = false;
    let stopProgram = false;
    let lineError = null;
    let hasMoveWord = false;

    for (const tok of tokens) {
      if (tok.letter === 'G') {
        const g = Math.round(tok.value);
        if (g === 0 || g === 1 || g === 2 || g === 3) {
          motionMode = g;
        } else if (g === 17) {
          plane = 'G17';
        } else if (g === 18 || g === 19) {
          lineError = `Line ${lineNumber}: Only XY plane (G17) is supported in 2.5D CAM Lab (received G${g}).`;
        } else if (g === 20) {
          unitScale = 25.4;
        } else if (g === 21) {
          unitScale = 1;
        } else if (g === 28) {
          isHomeCmd = true;
        } else if (g === 90) {
          positioning = 'G90';
        } else if (g === 91) {
          positioning = 'G91';
        } else {
          lineError = `Line ${lineNumber}: Unsupported G-code G${tok.value}. Supported: G00, G01, G02, G03, G17, G20, G21, G28, G90, G91.`;
        }
      } else if (tok.letter === 'M') {
        const m = Math.round(tok.value);
        if (m === 3 || m === 4) {
          spindleOn = true;
        } else if (m === 5) {
          spindleOn = false;
        } else if (m === 2 || m === 30) {
          spindleOn = false;
          stopProgram = true;
        } else {
          lineError = `Line ${lineNumber}: Unsupported M-code M${tok.value}. Supported: M03, M04, M05, M02, M30.`;
        }
      } else if (['X', 'Y', 'Z', 'I', 'J', 'R', 'F', 'S', 'E'].includes(tok.letter)) {
        words[tok.letter] = tok.value * (['F', 'S', 'E'].includes(tok.letter) ? 1 : unitScale);
        if (['X', 'Y', 'Z'].includes(tok.letter)) hasMoveWord = true;
      } else {
        lineError = `Line ${lineNumber}: Unsupported word "${tok.raw}".`;
      }
    }

    if ('F' in words) {
      const fMm = words.F * unitScale;
      if (fMm <= 0) {
        lineError = `Line ${lineNumber}: Feedrate F must be positive.`;
      } else {
        feedMmMin = fMm;
      }
    }

    if (lineError) {
      errors.push({ lineNumber, message: lineError });
      lineRecord.error = lineError;
      lines.push(lineRecord);
      if (stopProgram) break;
      continue;
    }

    let nextPos = { ...curPos };
    if (isHomeCmd) {
      const safeZ = mode === 'printer' ? 20 : 22;
      nextPos = { x: 0, y: 0, z: safeZ };
    } else if (hasMoveWord) {
      if (positioning === 'G90') {
        if ('X' in words) nextPos.x = words.X;
        if ('Y' in words) nextPos.y = words.Y;
        if ('Z' in words) nextPos.z = words.Z;
      } else {
        if ('X' in words) nextPos.x += words.X;
        if ('Y' in words) nextPos.y += words.Y;
        if ('Z' in words) nextPos.z += words.Z;
      }
    }

    let extrudingMove = spindleOn;
    if (mode === 'printer' && 'E' in words) {
      const nextE = positioning === 'G90' ? words.E : ePos + words.E;
      extrudingMove = nextE > ePos + 1e-6 || spindleOn;
      ePos = nextE;
    }

    const shouldCreateMove =
      isHomeCmd ||
      hasMoveWord ||
      ((motionMode === 2 || motionMode === 3) && ('I' in words || 'J' in words));

    if (shouldCreateMove) {
      const isRapid = isHomeCmd || motionMode === 0;
      let subPoints = [nextPos];
      let moveLenMm = Math.hypot(
        nextPos.x - curPos.x,
        nextPos.y - curPos.y,
        nextPos.z - curPos.z
      );

      if (!isRapid && (motionMode === 2 || motionMode === 3)) {
        const arc = sampleArcPoints({
          start: curPos,
          end: nextPos,
          words,
          isCW: motionMode === 2,
        });
        if (arc.error) {
          const msg = `Line ${lineNumber}: ${arc.error}`;
          errors.push({ lineNumber, message: msg });
          lineRecord.error = msg;
          lines.push(lineRecord);
          continue;
        }
        subPoints = arc.points;
        moveLenMm = Math.hypot(arc.arcLengthMm, nextPos.z - curPos.z);
      }

      if (moveLenMm > 1e-5) {
        const checkStart = validateTipTarget(curPos, mode, lineNumber);
        const checkEnd = validateTipTarget(nextPos, mode, lineNumber);
        if (!checkEnd.ok) {
          errors.push({ lineNumber, message: checkEnd.error });
          lineRecord.error = checkEnd.error;
          lines.push(lineRecord);
          continue;
        }
        if (!checkStart.ok) {
          errors.push({ lineNumber, message: checkStart.error });
          lineRecord.error = checkStart.error;
          lines.push(lineRecord);
          continue;
        }

        const activeFeed = isRapid ? DEFAULT_RAPID_FEED_MM_MIN : feedMmMin;
        // Convert mm/min to seconds, with a subtle floor so tiny plunges remain smooth
        const totalMoveDuration = Math.max(0.03, (moveLenMm / activeFeed) * 60);

        const moveKind = isRapid ? 'rapid' : 'cut';
        if (isRapid) rapidLengthMm += moveLenMm;
        else cutLengthMm += moveLenMm;

        let prevSub = curPos;
        for (let pIdx = 0; pIdx < subPoints.length; pIdx++) {
          const nextSub = subPoints[pIdx];
          const subLen = Math.hypot(
            nextSub.x - prevSub.x,
            nextSub.y - prevSub.y,
            nextSub.z - prevSub.z
          );
          if (subLen < 1e-6) continue;
          const subDur = (subLen / Math.max(moveLenMm, 1e-6)) * totalMoveDuration;
          const startTip = gcodeToWorldTip(prevSub, mode);
          const endTip = gcodeToWorldTip(nextSub, mode);

          segments.push({
            index: segments.length,
            lineNumber,
            gMode: isHomeCmd ? 'G28' : `G0${motionMode}`,
            type: moveKind,
            spindleOn: moveKind === 'cut' ? extrudingMove || mode === 'router' : spindleOn,
            extruding: mode === 'printer' && moveKind === 'cut' && extrudingMove,
            feedMmMin: activeFeed,
            lengthMm: subLen,
            startMm: { ...prevSub },
            endMm: { ...nextSub },
            startTip,
            endTip,
            startQ: worldTipToWristQ(startTip),
            endQ: worldTipToWristQ(endTip),
            startTime: elapsedTime,
            endTime: elapsedTime + subDur,
            duration: subDur,
          });

          elapsedTime += subDur;
          prevSub = nextSub;
        }

        lineRecord.hasMotion = true;
      }

      curPos = nextPos;
    }

    lines.push(lineRecord);
    if (stopProgram) break;
  }

  return {
    mode,
    plane,
    segments,
    lines,
    errors,
    valid: errors.length === 0,
    totalDuration: elapsedTime,
    rapidLengthMm,
    cutLengthMm,
    totalLengthMm: rapidLengthMm + cutLengthMm,
  };
}

/**
 * Sample tool tip, Cartesian joint configuration q, and active G-code line at playback time t.
 */
export function sampleCamProgramAtTime(parsed, t) {
  if (!parsed || parsed.segments.length === 0) {
    const idleMm = { x: 0, y: 0, z: parsed?.mode === 'printer' ? 12 : 15 };
    const tip = gcodeToWorldTip(idleMm, parsed?.mode || 'router');
    return {
      posMm: idleMm,
      worldTip: tip,
      q: worldTipToWristQ(tip),
      mode: 'idle',
      spindleOn: false,
      activeLineNumber: null,
      segmentIndex: -1,
      progress: 0,
    };
  }

  const total = parsed.totalDuration;
  const clampedT = Math.max(0, Math.min(total, t));
  const segs = parsed.segments;

  let chosen = segs[segs.length - 1];
  for (let i = 0; i < segs.length; i++) {
    if (clampedT <= segs[i].endTime || i === segs.length - 1) {
      chosen = segs[i];
      break;
    }
  }

  const u = chosen.duration > 1e-6 ? Math.max(0, Math.min(1, (clampedT - chosen.startTime) / chosen.duration)) : 1;

  const posMm = {
    x: chosen.startMm.x + (chosen.endMm.x - chosen.startMm.x) * u,
    y: chosen.startMm.y + (chosen.endMm.y - chosen.startMm.y) * u,
    z: chosen.startMm.z + (chosen.endMm.z - chosen.startMm.z) * u,
  };
  const worldTip = gcodeToWorldTip(posMm, parsed.mode);

  return {
    posMm,
    worldTip,
    q: worldTipToWristQ(worldTip),
    mode: chosen.type,
    gMode: chosen.gMode,
    spindleOn: chosen.spindleOn,
    activeLineNumber: chosen.lineNumber,
    segmentIndex: chosen.index,
    progress: total > 0 ? clampedT / total : 0,
  };
}

/** Find the first playback timestamp (segment startTime) associated with a G-code line. */
export function getTimeForLine(parsed, lineNumber) {
  if (!parsed || !parsed.segments) return null;
  const seg = parsed.segments.find((s) => s.lineNumber === lineNumber);
  return seg ? seg.startTime : null;
}
