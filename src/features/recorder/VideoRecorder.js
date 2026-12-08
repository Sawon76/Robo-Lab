import * as THREE from 'three';
import { getPartLabelAnchors } from '../tour/JointIndicators3D.jsx';
import { JOINT_COLORS } from '../../constants/jointColors.js';
import { getRobotConfig } from '../../robots/index.js';

const CANDIDATE_MIME_TYPES = [
  { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4', label: 'MP4' },
  { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
  { mime: 'video/webm;codecs=vp9', ext: 'webm', label: 'WebM' },
  { mime: 'video/webm;codecs=vp8', ext: 'webm', label: 'WebM' },
  { mime: 'video/webm', ext: 'webm', label: 'WebM' },
];

/**
 * Checks browser support for MediaRecorder + canvas.captureStream and picks MP4 or WebM.
 */
export function getVideoSupportInfo() {
  if (
    typeof window === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  ) {
    return {
      supported: false,
      mimeType: null,
      extension: null,
      label: 'Unavailable',
      reason:
        'Video recording requires MediaRecorder and canvas.captureStream(), which are not supported in this browser.',
    };
  }

  for (const item of CANDIDATE_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(item.mime)) {
      return {
        supported: true,
        mimeType: item.mime,
        extension: item.ext,
        label: item.label,
        reason: null,
      };
    }
  }

  return {
    supported: true,
    mimeType: '',
    extension: 'webm',
    label: 'WebM',
    reason: null,
  };
}

const _projVec = new THREE.Vector3();

/**
 * Projects a robotics Z-up point (x, y, z) into 2D pixels inside the composite recording canvas.
 * Inside RoboScene, robotics Z-up is rotated by Rx(-pi/2), so:
 *   Three.x = x, Three.y = z, Three.z = -y.
 */
function projectRoboticsToCanvas(pos, camera, drawX, drawY, drawW, drawH) {
  _projVec.set(pos[0], pos[2], -pos[1]);
  _projVec.project(camera);
  if (_projVec.z > 1 || _projVec.z < -1) return null;
  return {
    x: drawX + (_projVec.x * 0.5 + 0.5) * drawW,
    y: drawY + (-_projVec.y * 0.5 + 0.5) * drawH,
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Composites the live WebGL 3D frame with 2D projected part labels, active joint readout,
 * header title, and phase captions onto an offscreen 1280x720 canvas for MediaRecorder.
 */
export function drawCompositeRecordingFrame({
  compositeCanvas,
  webglCanvas,
  camera,
  robotId,
  evalState,
  labelSize = 13,
}) {
  const ctx = compositeCanvas.getContext('2d');
  if (!ctx || !webglCanvas) return;

  const W = compositeCanvas.width;
  const H = compositeCanvas.height;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, W, H);

  // Preserve WebGL aspect ratio inside 1280x720
  const srcW = webglCanvas.width || W;
  const srcH = webglCanvas.height || H;
  const scale = Math.min(W / srcW, H / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const drawX = (W - drawW) * 0.5;
  const drawY = (H - drawH) * 0.5;

  ctx.drawImage(webglCanvas, drawX, drawY, drawW, drawH);

  const config = getRobotConfig(robotId);

  // Project and draw 3D part labels when visible during stationary intro
  if (evalState.showPartLabels && camera) {
    camera.updateMatrixWorld();
    const anchors = getPartLabelAnchors(robotId, evalState.q);
    ctx.font = `600 ${labelSize}px "Plus Jakarta Sans", sans-serif`;
    const placedBoxes = [];
    const padX = Math.max(14, Math.round(labelSize * 1.1));
    const boxH = Math.round(labelSize * 1.75);

    for (const a of anchors) {
      const pt = projectRoboticsToCanvas(a.pos, camera, drawX, drawY, drawW, drawH);
      if (!pt) continue;
      const textW = ctx.measureText(a.label).width;
      const boxW = textW + padX;
      const bx = Math.max(16, Math.min(W - boxW - 16, pt.x - boxW / 2));
      let by = Math.max(62, Math.min(H - 110, pt.y - boxH / 2));

      // Nudge downward if overlapping a previously placed label
      for (const prev of placedBoxes) {
        const horizOverlap = bx < prev.x + prev.w + 6 && bx + boxW + 6 > prev.x;
        const vertOverlap = by < prev.y + prev.h + 4 && by + boxH + 4 > prev.y;
        if (horizOverlap && vertOverlap) {
          by = Math.min(H - 110, prev.y + prev.h + 6);
        }
      }
      placedBoxes.push({ x: bx, y: by, w: boxW, h: boxH });

      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      drawRoundedRect(ctx, bx, by, boxW, boxH, 5);
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.textBaseline = 'middle';
      ctx.fillText(a.label, bx + padX * 0.5, by + boxH / 2);
    }
  }

  // Top banner with robot title & live joint telemetry
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  drawRoundedRect(ctx, 20, 16, W - 40, 40, 8);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 15px "Plus Jakarta Sans", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(`RoboLab · ${config.name} (${config.configuration}) — ${config.task.title}`, 34, 36);

  const jointText = config.joints
    .map((j, idx) => `J${idx + 1} ${j.symbol}: ${evalState.q[idx].toFixed(j.type === 'R' ? 1 : 2)}${j.unit}`)
    .join('   ·   ');
  ctx.font = '500 13px "IBM Plex Mono", monospace';
  const jTextW = ctx.measureText(jointText).width;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(jointText, W - 34 - jTextW, 36);

  // Active joint highlight pill in top-left below banner
  if (evalState.activeJointIndex !== null && evalState.activeJointIndex !== undefined) {
    const jIdx = evalState.activeJointIndex;
    const joint = config.joints[jIdx];
    const color = JOINT_COLORS[jIdx].hex;
    const badgeText = `Active: J${jIdx + 1} ${joint.label} (${joint.type === 'R' ? 'Revolute' : 'Prismatic'}) = ${evalState.q[jIdx].toFixed(joint.type === 'R' ? 1 : 3)} ${joint.unit}`;
    ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
    const bw = ctx.measureText(badgeText).width + 24;
    ctx.fillStyle = color;
    drawRoundedRect(ctx, 20, 66, bw, 30, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(badgeText, 32, 81);
  }

  // Bottom caption bar
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  drawRoundedRect(ctx, 20, H - 72, W - 40, 54, 8);
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(evalState.segmentLabel.toUpperCase(), 34, H - 53);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '500 15px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(evalState.caption, 34, H - 33);
}

/**
 * Triggers a browser file download for a recorded video Blob.
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
