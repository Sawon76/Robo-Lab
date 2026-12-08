import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { getKinematics } from '../../kinematics/index.js';
import { JOINT_COLORS } from '../../constants/jointColors.js';

const EPS = 1e-3;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Generates an indexed BufferGeometry by evaluating fk(q) over a 2D (u, v) parameter grid.
 * Because it calls fk() directly, zero kinematics math is duplicated here.
 */
function buildParametricPatch(fkFn, uSteps, vSteps, evalQ) {
  const positions = [];
  const indices = [];

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      const p = fkFn(evalQ(u, v)).position;
      positions.push(p.x, p.y, p.z);
    }
  }

  const rowStride = vSteps + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let iv = 0; iv < vSteps; iv++) {
      const a = iu * rowStride + iv;
      const b = (iu + 1) * rowStride + iv;
      const c = (iu + 1) * rowStride + (iv + 1);
      const d = iu * rowStride + (iv + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Merges an array of indexed BufferGeometries into one geometry for a single draw call.
 */
function mergePatchGeometries(geoms) {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geoms) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geoms) {
    const posArr = g.attributes.position.array;
    const normArr = g.attributes.normal.array;
    const idxArr = g.index.array;

    positions.set(posArr, vOffset * 3);
    normals.set(normArr, vOffset * 3);
    for (let k = 0; k < idxArr.length; k++) {
      indices[iOffset + k] = idxArr[k] + vOffset;
    }

    vOffset += g.attributes.position.count;
    iOffset += idxArr.length;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Samples a 1D curve in joint space while holding the other joints fixed.
 */
function buildCurvePoints(fkFn, steps, evalQ) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const p = fkFn(evalQ(i / steps)).position;
    pts.push([p.x, p.y, p.z]);
  }
  return pts;
}

/**
 * WorkEnvelope renders the wrist-point workspace progressively and grows with the arm position q:
 *   - 'off'    : hidden
 *   - 'curve'  : Stage 1 — sweeps J1 from min up to q[0] with current J2, J3
 *   - 'surface': Stage 2 — sweeps J1 ([min, q[0]]) & J2 ([min, q[1]]) with current J3
 *   - 'volume' : Stage 3 — sweeps J1 ([min, q[0]]), J2 ([min, q[1]]), J3 ([min, q[2]])
 * For SCARA, also draws the highlighted straight-elbow (theta2 = 0 deg) outer boundary arc.
 * Supports a world-space Y section-cut plane (0..100%) to inspect the interior.
 */
export default function WorkEnvelope({
  robotId,
  q,
  mode = 'volume',
  sectionCut = 100,
}) {
  const kin = getKinematics(robotId);
  const { fk, KINEMATICS_META } = kin;
  const joints = KINEMATICS_META.joints;
  const [j0, j1, j2] = joints;

  const q0 = clamp(q?.[0] ?? j0.home, j0.min, j0.max);
  const q1 = clamp(q?.[1] ?? j1.home, j1.min, j1.max);
  const q2 = clamp(q?.[2] ?? j2.home, j2.min, j2.max);

  const span0 = q0 - j0.min;
  const span1 = q1 - j1.min;
  const span2 = q2 - j2.min;

  const fullSpan0 = Math.max(j0.max - j0.min, EPS);
  const fullSpan1 = Math.max(j1.max - j1.min, EPS);
  const fullSpan2 = Math.max(j2.max - j2.min, EPS);

  // Current wrist marker so students see the arm tip driving the growing sweep
  const wristPos = useMemo(() => fk([q0, q1, q2]).position, [fk, q0, q1, q2]);

  // Clipping plane in Three.js world space:
  // Inside our [-pi/2, 0, 0] group, robotics +Y maps to Three -Z.
  // Plane normal (0, 0, -1) keeps Three.js z >= -constant, i.e., robotics y <= cutY.
  const cutY = -2.0 + (sectionCut / 100) * 4.0;
  const clipPlanes = useMemo(() => {
    if (sectionCut >= 99.5) return [];
    return [new THREE.Plane(new THREE.Vector3(0, 0, -1), cutY)];
  }, [sectionCut, cutY]);

  // Stage 1: J1 curve sweep growing from j0.min to q0, plus faint dashed remaining track to j0.max
  const { activeCurvePoints, remainingCurvePoints } = useMemo(() => {
    if (mode !== 'curve') {
      return { activeCurvePoints: [], remainingCurvePoints: [] };
    }
    const activeSteps = Math.max(8, Math.ceil((span0 / fullSpan0) * 64));
    const active =
      span0 >= EPS
        ? buildCurvePoints(fk, activeSteps, (t) => [j0.min + t * span0, q1, q2])
        : [];

    const remSpan = j0.max - q0;
    const remSteps = Math.max(8, Math.ceil((remSpan / fullSpan0) * 64));
    const remaining =
      remSpan >= EPS
        ? buildCurvePoints(fk, remSteps, (t) => [q0 + t * remSpan, q1, q2])
        : [];

    return { activeCurvePoints: active, remainingCurvePoints: remaining };
  }, [mode, fk, j0.min, j0.max, span0, fullSpan0, q0, q1, q2]);

  // Stage 2: J1 + J2 surface sweep growing across [j0.min, q0] x [j1.min, q1] at current q2
  const { surfaceGeometry, fallbackSurfaceCurve } = useMemo(() => {
    if (mode !== 'surface') {
      return { surfaceGeometry: null, fallbackSurfaceCurve: [] };
    }

    if (span0 >= EPS && span1 >= EPS) {
      const uSteps = Math.max(6, Math.round((span0 / fullSpan0) * 36));
      const vSteps = Math.max(6, Math.round((span1 / fullSpan1) * 24));
      const geom = buildParametricPatch(fk, uSteps, vSteps, (u, v) => [
        j0.min + u * span0,
        j1.min + v * span1,
        q2,
      ]);
      return { surfaceGeometry: geom, fallbackSurfaceCurve: [] };
    }

    // Graceful 1D fallback if one joint is currently at its minimum limit
    if (span0 >= EPS) {
      const steps = Math.max(8, Math.ceil((span0 / fullSpan0) * 48));
      return {
        surfaceGeometry: null,
        fallbackSurfaceCurve: buildCurvePoints(fk, steps, (t) => [j0.min + t * span0, q1, q2]),
      };
    }
    if (span1 >= EPS) {
      const steps = Math.max(8, Math.ceil((span1 / fullSpan1) * 32));
      return {
        surfaceGeometry: null,
        fallbackSurfaceCurve: buildCurvePoints(fk, steps, (t) => [q0, j1.min + t * span1, q2]),
      };
    }

    return { surfaceGeometry: null, fallbackSurfaceCurve: [] };
  }, [mode, fk, j0.min, j1.min, span0, span1, fullSpan0, fullSpan1, q0, q1, q2]);

  useEffect(() => {
    return () => {
      if (surfaceGeometry) surfaceGeometry.dispose();
    };
  }, [surfaceGeometry]);

  // Stage 3: 3D volume sweep growing across [j0.min, q0] x [j1.min, q1] x [j2.min, q2]
  const { volumeGeometry, volumeFallbackSurface, volumeFallbackCurve } = useMemo(() => {
    if (mode !== 'volume') {
      return { volumeGeometry: null, volumeFallbackSurface: null, volumeFallbackCurve: [] };
    }

    const active0 = span0 >= EPS;
    const active1 = span1 >= EPS;
    const active2 = span2 >= EPS;

    const s0 = Math.max(8, Math.round((span0 / fullSpan0) * 28));
    const s1 = Math.max(8, Math.round((span1 / fullSpan1) * 20));
    const s2 = Math.max(8, Math.round((span2 / fullSpan2) * 18));

    const lerp0 = (t) => j0.min + t * span0;
    const lerp1 = (t) => j1.min + t * span1;
    const lerp2 = (t) => j2.min + t * span2;

    if (active0 && active1 && active2) {
      const patches = [
        // J1 = min and J1 = q0
        buildParametricPatch(fk, s1, s2, (u, v) => [j0.min, lerp1(u), lerp2(v)]),
        buildParametricPatch(fk, s1, s2, (u, v) => [q0, lerp1(u), lerp2(v)]),
        // J2 = min and J2 = q1
        buildParametricPatch(fk, s0, s2, (u, v) => [lerp0(u), j1.min, lerp2(v)]),
        buildParametricPatch(fk, s0, s2, (u, v) => [lerp0(u), q1, lerp2(v)]),
        // J3 = min and J3 = q2
        buildParametricPatch(fk, s0, s1, (u, v) => [lerp0(u), lerp1(v), j2.min]),
        buildParametricPatch(fk, s0, s1, (u, v) => [lerp0(u), lerp1(v), q2]),
      ];

      // For SCARA, include the straight-elbow (theta2 = 0) outer wall when theta2 >= 0 is swept
      if (robotId === 'scara' && j1.min < 0 && q1 > 0) {
        patches.push(
          buildParametricPatch(fk, s0, s2, (u, v) => [lerp0(u), 0, lerp2(v)])
        );
      }

      return {
        volumeGeometry: mergePatchGeometries(patches),
        volumeFallbackSurface: null,
        volumeFallbackCurve: [],
      };
    }

    // Graceful 2D fallback if exactly one joint sits at its minimum limit
    if (active0 && active1) {
      return {
        volumeGeometry: null,
        volumeFallbackSurface: buildParametricPatch(fk, s0, s1, (u, v) => [
          lerp0(u),
          lerp1(v),
          q2,
        ]),
        volumeFallbackCurve: [],
      };
    }
    if (active0 && active2) {
      return {
        volumeGeometry: null,
        volumeFallbackSurface: buildParametricPatch(fk, s0, s2, (u, v) => [
          lerp0(u),
          q1,
          lerp2(v),
        ]),
        volumeFallbackCurve: [],
      };
    }
    if (active1 && active2) {
      return {
        volumeGeometry: null,
        volumeFallbackSurface: buildParametricPatch(fk, s1, s2, (u, v) => [
          q0,
          lerp1(u),
          lerp2(v),
        ]),
        volumeFallbackCurve: [],
      };
    }

    // Graceful 1D fallback if two joints sit at their minimum limits
    if (active0) {
      return {
        volumeGeometry: null,
        volumeFallbackSurface: null,
        volumeFallbackCurve: buildCurvePoints(fk, 32, (t) => [lerp0(t), q1, q2]),
      };
    }
    if (active1) {
      return {
        volumeGeometry: null,
        volumeFallbackSurface: null,
        volumeFallbackCurve: buildCurvePoints(fk, 24, (t) => [q0, lerp1(t), q2]),
      };
    }
    if (active2) {
      return {
        volumeGeometry: null,
        volumeFallbackSurface: null,
        volumeFallbackCurve: buildCurvePoints(fk, 24, (t) => [q0, q1, lerp2(t)]),
      };
    }

    return { volumeGeometry: null, volumeFallbackSurface: null, volumeFallbackCurve: [] };
  }, [
    mode,
    fk,
    robotId,
    j0.min,
    j1.min,
    j2.min,
    span0,
    span1,
    span2,
    fullSpan0,
    fullSpan1,
    fullSpan2,
    q0,
    q1,
    q2,
  ]);

  useEffect(() => {
    return () => {
      if (volumeGeometry) volumeGeometry.dispose();
    };
  }, [volumeGeometry]);

  useEffect(() => {
    return () => {
      if (volumeFallbackSurface) volumeFallbackSurface.dispose();
    };
  }, [volumeFallbackSurface]);

  // SCARA straight-elbow (theta2 = 0) outer boundary curves growing along [j0.min, q0]
  const scaraOuterArcs = useMemo(() => {
    if (robotId !== 'scara' || mode === 'off' || span0 < EPS) return [];
    const zLevels =
      mode === 'volume' && span2 >= EPS ? [j2.min, q2] : [q2];
    const steps = Math.max(8, Math.ceil((span0 / fullSpan0) * 64));

    return zLevels.map((zVal) =>
      buildCurvePoints(fk, steps, (t) => [j0.min + t * span0, 0, zVal])
    );
  }, [robotId, mode, fk, j0.min, j2.min, span0, span2, fullSpan0, q2]);

  if (mode === 'off') return null;

  const activeSurface = surfaceGeometry || volumeFallbackSurface;
  const activeFallbackCurve =
    mode === 'surface' ? fallbackSurfaceCurve : volumeFallbackCurve;

  const beadColor =
    mode === 'curve'
      ? JOINT_COLORS[0].hex
      : mode === 'surface'
      ? JOINT_COLORS[1].hex
      : '#0284c7';

  return (
    <group>
      {/* Stage 1: J1 Swept Curve + faint remaining travel track */}
      {mode === 'curve' && activeCurvePoints.length > 1 && (
        <Line
          points={activeCurvePoints}
          color={JOINT_COLORS[0].hex}
          lineWidth={3.5}
        />
      )}
      {mode === 'curve' && remainingCurvePoints.length > 1 && (
        <Line
          points={remainingCurvePoints}
          color="#94a3b8"
          lineWidth={1.5}
          dashed
          dashSize={0.06}
          gapSize={0.05}
          transparent
          opacity={0.55}
        />
      )}

      {/* Stage 2 (or Volume degenerate fallback): Parametric Surface */}
      {activeSurface && (
        <group>
          <mesh geometry={activeSurface}>
            <meshStandardMaterial
              color={mode === 'surface' ? JOINT_COLORS[1].hex : '#0284c7'}
              transparent
              opacity={0.28}
              roughness={0.6}
              metalness={0.05}
              side={THREE.DoubleSide}
              depthWrite={false}
              clippingPlanes={clipPlanes}
            />
          </mesh>
          <mesh geometry={activeSurface}>
            <meshBasicMaterial
              color={mode === 'surface' ? JOINT_COLORS[1].hex : '#0369a1'}
              wireframe
              transparent
              opacity={0.3}
              clippingPlanes={clipPlanes}
            />
          </mesh>
        </group>
      )}

      {/* 1D Fallback Curve when surface/volume is collapsed along 1–2 minimum axes */}
      {activeFallbackCurve.length > 1 && (
        <Line
          points={activeFallbackCurve}
          color={beadColor}
          lineWidth={3}
        />
      )}

      {/* Stage 3: Full 3D Volume grown to current [q0, q1, q2] */}
      {mode === 'volume' && volumeGeometry && (
        <group>
          <mesh geometry={volumeGeometry}>
            <meshStandardMaterial
              color="#0284c7"
              transparent
              opacity={0.2}
              roughness={0.55}
              metalness={0.05}
              side={THREE.DoubleSide}
              depthWrite={false}
              clippingPlanes={clipPlanes}
            />
          </mesh>
          <mesh geometry={volumeGeometry}>
            <meshBasicMaterial
              color="#0369a1"
              wireframe
              transparent
              opacity={0.16}
              clippingPlanes={clipPlanes}
            />
          </mesh>
        </group>
      )}

      {/* Glowing wrist tip marker showing the active corner growing the sweep */}
      <mesh position={[wristPos.x, wristPos.y, wristPos.z]}>
        <sphereGeometry args={[0.032, 16, 16]} />
        <meshStandardMaterial
          color={beadColor}
          emissive={beadColor}
          emissiveIntensity={0.45}
          roughness={0.3}
        />
      </mesh>

      {/* SCARA straight-elbow (theta2 = 0) outer boundary highlight */}
      {scaraOuterArcs.map((pts, idx) => (
        <Line
          key={idx}
          points={pts}
          color="#d97706"
          lineWidth={2.5}
          dashed
          dashSize={0.08}
          gapSize={0.05}
        />
      ))}

      {/* Subtle section-cut indicator line on the floor when slicing */}
      {sectionCut < 99.5 && (mode === 'surface' || mode === 'volume') && (
        <Line
          points={[
            [-2.2, cutY, 0.005],
            [2.2, cutY, 0.005],
          ]}
          color="#dc2626"
          lineWidth={1.5}
          dashed
          dashSize={0.07}
          gapSize={0.04}
        />
      )}
    </group>
  );
}
