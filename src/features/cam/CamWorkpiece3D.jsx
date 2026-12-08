import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  MM_TO_WORLD,
  STOCK_SIZE_MM,
  WORLD_BED_Z,
  WORLD_STOCK_TOP_Z,
  WORLD_TABLE_Z,
} from './gcodeParser.js';

const GRID_NX = 112;
const GRID_NY = 84;
const HALF_X_MM = STOCK_SIZE_MM.x / 2; // 80 mm
const HALF_Y_MM = STOCK_SIZE_MM.y / 2; // 60 mm
const STOCK_W = STOCK_SIZE_MM.x * MM_TO_WORLD; // 0.96 m
const STOCK_D = STOCK_SIZE_MM.y * MM_TO_WORLD; // 0.72 m
const STOCK_H = STOCK_SIZE_MM.z * MM_TO_WORLD; // 0.144 m

const _upAxis = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();

/**
 * Heavy bolted CNC / Printer worktable centered under the Cartesian gantry.
 */
function WorktableBase({ mode }) {
  const clampOffsets = [
    [-STOCK_W * 0.5 - 0.035, -STOCK_D * 0.36],
    [STOCK_W * 0.5 + 0.035, -STOCK_D * 0.36],
    [-STOCK_W * 0.5 - 0.035, STOCK_D * 0.36],
    [STOCK_W * 0.5 + 0.035, STOCK_D * 0.36],
  ];

  return (
    <group>
      {/* Heavy pedestal plinth on floor */}
      <mesh position={[0, 0, 0.05]} castShadow receiveShadow>
        <boxGeometry args={[1.18, 0.88, 0.1]} />
        <meshStandardMaterial color="#334155" roughness={0.68} metalness={0.35} />
      </mesh>

      {/* Main machined aluminum T-slot bed */}
      <mesh position={[0, 0, 0.12]} castShadow receiveShadow>
        <boxGeometry args={[1.34, 1.04, 0.04]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.35} metalness={0.75} />
      </mesh>

      {/* Machined T-slot grooves along X */}
      {[-0.38, -0.22, -0.06, 0.1, 0.26, 0.42].map((gy, idx) => (
        <mesh key={idx} position={[0, gy, WORLD_TABLE_Z + 0.001]}>
          <boxGeometry args={[1.28, 0.012, 0.003]} />
          <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.6} />
        </mesh>
      ))}

      {/* Corner toe clamps in router mode */}
      {mode === 'router' &&
        clampOffsets.map(([cx, cy], idx) => (
          <group key={idx} position={[cx, cy, WORLD_TABLE_Z + 0.02]}>
            <mesh castShadow>
              <boxGeometry args={[0.075, 0.042, 0.04]} />
              <meshStandardMaterial color="#1e293b" roughness={0.45} metalness={0.7} />
            </mesh>
            <mesh position={[cx > 0 ? -0.022 : 0.022, 0, 0.022]} castShadow>
              <boxGeometry args={[0.04, 0.028, 0.012]} />
              <meshStandardMaterial color="#b45309" roughness={0.35} metalness={0.5} />
            </mesh>
          </group>
        ))}
    </group>
  );
}

/**
 * 2.5D subtractive CNC stock block updated incrementally via heightfield vertex deformation.
 */
function StockRemovalBlock({ parsed, currentTime, toolDiameterMm }) {
  const heightsRef = useRef(new Float32Array((GRID_NX + 1) * (GRID_NY + 1)));
  const lastStampIdxRef = useRef(0);
  const lastKeyRef = useRef('');

  // Pre-sample dense cutter stamps along every cutting segment
  const stamps = useMemo(() => {
    if (!parsed || !parsed.segments) return [];
    const list = [];
    for (const seg of parsed.segments) {
      if (seg.type !== 'cut') continue;
      // Only consider moves that approach or enter stock top (<= 0.5 mm)
      if (seg.startMm.z > 0.5 && seg.endMm.z > 0.5) continue;

      const subSteps = Math.max(1, Math.ceil(seg.lengthMm / 1.4));
      for (let k = 0; k <= subSteps; k++) {
        const u = k / subSteps;
        list.push({
          xMm: seg.startMm.x + (seg.endMm.x - seg.startMm.x) * u,
          yMm: seg.startMm.y + (seg.endMm.y - seg.startMm.y) * u,
          zMm: seg.startMm.z + (seg.endMm.z - seg.startMm.z) * u,
          time: seg.startTime + seg.duration * u,
        });
      }
    }
    return list;
  }, [parsed]);

  // Pre-allocate top surface heightfield BufferGeometry
  const topGeometry = useMemo(() => {
    const vertCount = (GRID_NX + 1) * (GRID_NY + 1);
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices = [];

    for (let iy = 0; iy <= GRID_NY; iy++) {
      const v = iy / GRID_NY;
      const yWorld = (-HALF_Y_MM + v * STOCK_SIZE_MM.y) * MM_TO_WORLD;
      for (let ix = 0; ix <= GRID_NX; ix++) {
        const u = ix / GRID_NX;
        const xWorld = (-HALF_X_MM + u * STOCK_SIZE_MM.x) * MM_TO_WORLD;
        const idx = iy * (GRID_NX + 1) + ix;
        positions[idx * 3] = xWorld;
        positions[idx * 3 + 1] = yWorld;
        positions[idx * 3 + 2] = WORLD_STOCK_TOP_Z;

        // Anodized dark slate top surface color
        colors[idx * 3] = 0.22;
        colors[idx * 3 + 1] = 0.29;
        colors[idx * 3 + 2] = 0.38;
      }
    }

    for (let iy = 0; iy < GRID_NY; iy++) {
      for (let ix = 0; ix < GRID_NX; ix++) {
        const a = iy * (GRID_NX + 1) + ix;
        const b = a + 1;
        const c = (iy + 1) * (GRID_NX + 1) + ix;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      topGeometry.dispose();
    };
  }, [topGeometry]);

  // Incrementally stamp newly elapsed cutter passes into heightfield
  useEffect(() => {
    const targetKey = `${stamps.length}:${toolDiameterMm}`;
    let targetCount = 0;
    for (let i = 0; i < stamps.length; i++) {
      if (stamps[i].time <= currentTime + 1e-4) {
        targetCount = i + 1;
      } else {
        break;
      }
    }

    const heights = heightsRef.current;
    let startIdx = lastStampIdxRef.current;

    if (lastKeyRef.current !== targetKey || targetCount < startIdx) {
      heights.fill(0);
      startIdx = 0;
      lastKeyRef.current = targetKey;
    }

    if (startIdx !== targetCount || targetCount === 0) {
      const radiusMm = Math.max(1.5, toolDiameterMm * 0.5);
      const cellDx = STOCK_SIZE_MM.x / GRID_NX;
      const cellDy = STOCK_SIZE_MM.y / GRID_NY;
      const rSq = radiusMm * radiusMm;

      for (let s = startIdx; s < targetCount; s++) {
        const st = stamps[s];
        if (st.zMm >= 0) continue;
        const cutZ = Math.max(-STOCK_SIZE_MM.z + 0.5, st.zMm);

        const ixMin = Math.max(0, Math.floor((st.xMm - radiusMm + HALF_X_MM) / cellDx));
        const ixMax = Math.min(GRID_NX, Math.ceil((st.xMm + radiusMm + HALF_X_MM) / cellDx));
        const iyMin = Math.max(0, Math.floor((st.yMm - radiusMm + HALF_Y_MM) / cellDy));
        const iyMax = Math.min(GRID_NY, Math.ceil((st.yMm + radiusMm + HALF_Y_MM) / cellDy));

        for (let iy = iyMin; iy <= iyMax; iy++) {
          const vyMm = -HALF_Y_MM + iy * cellDy;
          const dy = vyMm - st.yMm;
          for (let ix = ixMin; ix <= ixMax; ix++) {
            const vxMm = -HALF_X_MM + ix * cellDx;
            const dx = vxMm - st.xMm;
            if (dx * dx + dy * dy <= rSq) {
              const idx = iy * (GRID_NX + 1) + ix;
              if (cutZ < heights[idx]) {
                heights[idx] = cutZ;
              }
            }
          }
        }
      }

      lastStampIdxRef.current = targetCount;

      const posAttr = topGeometry.attributes.position;
      const colAttr = topGeometry.attributes.color;
      const posArr = posAttr.array;
      const colArr = colAttr.array;

      for (let i = 0; i < heights.length; i++) {
        const h = heights[i];
        posArr[i * 3 + 2] = WORLD_STOCK_TOP_Z + h * MM_TO_WORLD;

        if (h < -0.15) {
          // Bright milled aluminum inside pocket, shaded subtly by depth
          const depthFrac = Math.min(1, Math.abs(h) / STOCK_SIZE_MM.z);
          colArr[i * 3] = 0.84 - depthFrac * 0.22;
          colArr[i * 3 + 1] = 0.88 - depthFrac * 0.18;
          colArr[i * 3 + 2] = 0.93 - depthFrac * 0.12;
        } else {
          // Uncut dark anodized stock skin
          colArr[i * 3] = 0.22;
          colArr[i * 3 + 1] = 0.29;
          colArr[i * 3 + 2] = 0.38;
        }
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      topGeometry.computeVertexNormals();
    }
  }, [stamps, currentTime, toolDiameterMm, topGeometry]);

  return (
    <group>
      {/* Solid side & bottom walls slightly inset so top heightfield sits flush */}
      <mesh
        position={[0, 0, WORLD_TABLE_Z + STOCK_H * 0.5 - 0.001]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[STOCK_W - 0.002, STOCK_D - 0.002, STOCK_H - 0.002]} />
        <meshStandardMaterial color="#475569" roughness={0.45} metalness={0.6} />
      </mesh>

      {/* Deformable milled top surface */}
      <mesh geometry={topGeometry} castShadow receiveShadow>
        <meshStandardMaterial
          vertexColors
          roughness={0.32}
          metalness={0.62}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/**
 * Heated PEI build plate + instanced filament beads extruded along G01/G02/G03 moves.
 */
function PrinterBedAndBeads({ parsed, currentTime, toolDiameterMm }) {
  const meshRef = useRef(null);

  const bedTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 384;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, 512, 384);

      // 10 mm grid cells (160 x 120 mm -> 16 x 12 cells)
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= 16; x++) {
        const px = (x / 16) * 512;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, 384);
        ctx.stroke();
      }
      for (let y = 0; y <= 12; y++) {
        const py = (y / 12) * 384;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(512, py);
        ctx.stroke();
      }

      // Origin crosshairs
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(256, 0);
      ctx.lineTo(256, 384);
      ctx.moveTo(0, 192);
      ctx.lineTo(512, 192);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      bedTexture.dispose();
    };
  }, [bedTexture]);

  const beadSegments = useMemo(() => {
    if (!parsed || !parsed.segments) return [];
    return parsed.segments.filter((s) => s.type === 'cut' && (s.extruding || s.spindleOn));
  }, [parsed]);

  const unitCylinderGeo = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 10), []);
  useEffect(() => {
    return () => {
      unitCylinderGeo.dispose();
    };
  }, [unitCylinderGeo]);

  useEffect(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const beadRadius = Math.max(0.0055, toolDiameterMm * MM_TO_WORLD * 0.36);

    let count = 0;
    for (let i = 0; i < beadSegments.length; i++) {
      const seg = beadSegments[i];
      if (currentTime <= seg.startTime + 1e-5) break;

      const u =
        currentTime >= seg.endTime
          ? 1
          : Math.max(0.02, (currentTime - seg.startTime) / Math.max(seg.duration, 1e-6));

      const ex = seg.startTip.x + (seg.endTip.x - seg.startTip.x) * u;
      const ey = seg.startTip.y + (seg.endTip.y - seg.startTip.y) * u;
      const ez = seg.startTip.z + (seg.endTip.z - seg.startTip.z) * u;

      _dir.set(ex - seg.startTip.x, ey - seg.startTip.y, ez - seg.startTip.z);
      const len = _dir.length();
      if (len < 1e-5) continue;

      _mid.set(
        (seg.startTip.x + ex) * 0.5,
        (seg.startTip.y + ey) * 0.5,
        (seg.startTip.z + ez) * 0.5 - beadRadius * 0.55
      );
      _dir.normalize();
      _quat.setFromUnitVectors(_upAxis, _dir);
      _scale.set(beadRadius, len + beadRadius * 0.4, beadRadius);
      _mat.compose(_mid, _quat, _scale);
      inst.setMatrixAt(count, _mat);
      count++;
    }

    inst.count = count;
    inst.instanceMatrix.needsUpdate = true;
  }, [beadSegments, currentTime, toolDiameterMm]);

  const bedThickness = WORLD_BED_Z - WORLD_TABLE_Z; // 0.06 m

  return (
    <group>
      {/* Heated bed frame */}
      <mesh position={[0, 0, WORLD_TABLE_Z + bedThickness * 0.45]} castShadow receiveShadow>
        <boxGeometry args={[STOCK_W + 0.04, STOCK_D + 0.04, bedThickness * 0.85]} />
        <meshStandardMaterial color="#ea580c" roughness={0.45} metalness={0.3} />
      </mesh>
      {/* PEI spring steel build plate */}
      <mesh position={[0, 0, WORLD_BED_Z - 0.002]} receiveShadow>
        <boxGeometry args={[STOCK_W, STOCK_D, 0.004]} />
        <meshStandardMaterial map={bedTexture} roughness={0.4} metalness={0.4} />
      </mesh>

      {/* Extruded PLA filament beads */}
      {beadSegments.length > 0 && (
        <instancedMesh
          key={beadSegments.length}
          ref={meshRef}
          args={[unitCylinderGeo, undefined, beadSegments.length]}
          frustumCulled={false}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial color="#0284c7" roughness={0.35} metalness={0.12} />
        </instancedMesh>
      )}
    </group>
  );
}

/**
 * Rapid (G00) dashed coral lines + Planned vs Completed Cut (G01/G02/G03) lines.
 */
function ToolpathLines({ parsed, currentTime, showToolpath }) {
  const rapidLineRef = useRef(null);

  const { rapidGeo, cutGeo, cutEndTimes } = useMemo(() => {
    const rapidPts = [];
    const cutPts = [];
    const endTimes = [];

    if (parsed && parsed.segments) {
      for (const seg of parsed.segments) {
        if (seg.type === 'rapid') {
          rapidPts.push(
            seg.startTip.x,
            seg.startTip.y,
            seg.startTip.z,
            seg.endTip.x,
            seg.endTip.y,
            seg.endTip.z
          );
        } else {
          cutPts.push(
            seg.startTip.x,
            seg.startTip.y,
            seg.startTip.z,
            seg.endTip.x,
            seg.endTip.y,
            seg.endTip.z
          );
          endTimes.push(seg.endTime);
        }
      }
    }

    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rapidPts, 3));

    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute('position', new THREE.Float32BufferAttribute(cutPts, 3));

    return { rapidGeo: rGeo, cutGeo: cGeo, cutEndTimes: endTimes };
  }, [parsed]);

  const completedGeo = useMemo(() => cutGeo.clone(), [cutGeo]);

  useEffect(() => {
    if (rapidLineRef.current) {
      rapidLineRef.current.computeLineDistances();
    }
  }, [rapidGeo]);

  useEffect(() => {
    let completedSegs = 0;
    for (let i = 0; i < cutEndTimes.length; i++) {
      if (cutEndTimes[i] <= currentTime + 1e-4) {
        completedSegs = i + 1;
      } else {
        break;
      }
    }
    completedGeo.setDrawRange(0, completedSegs * 2);
  }, [completedGeo, cutEndTimes, currentTime]);

  useEffect(() => {
    return () => {
      rapidGeo.dispose();
      cutGeo.dispose();
      completedGeo.dispose();
    };
  }, [rapidGeo, cutGeo, completedGeo]);

  if (!showToolpath || !parsed) return null;

  return (
    <group>
      {/* Rapid G00 moves */}
      <lineSegments ref={rapidLineRef} geometry={rapidGeo}>
        <lineDashedMaterial
          color="#dc2626"
          dashSize={0.024}
          gapSize={0.016}
          transparent
          opacity={0.72}
        />
      </lineSegments>

      {/* Remaining G01/G02/G03 toolpath */}
      <lineSegments geometry={cutGeo}>
        <lineBasicMaterial color="#0284c7" transparent opacity={0.35} />
      </lineSegments>

      {/* Completed G01/G02/G03 toolpath */}
      <lineSegments geometry={completedGeo}>
        <lineBasicMaterial color="#059669" />
      </lineSegments>
    </group>
  );
}

export default function CamWorkpiece3D({
  mode = 'router',
  parsed,
  currentTime = 0,
  toolDiameterMm = 6,
  showToolpath = true,
}) {
  return (
    <group>
      <WorktableBase mode={mode} />
      {mode === 'router' ? (
        <StockRemovalBlock
          parsed={parsed}
          currentTime={currentTime}
          toolDiameterMm={toolDiameterMm}
        />
      ) : (
        <PrinterBedAndBeads
          parsed={parsed}
          currentTime={currentTime}
          toolDiameterMm={toolDiameterMm}
        />
      )}
      <ToolpathLines parsed={parsed} currentTime={currentTime} showToolpath={showToolpath} />
    </group>
  );
}
