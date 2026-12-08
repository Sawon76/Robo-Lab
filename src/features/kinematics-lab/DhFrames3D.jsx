import { Line } from '@react-three/drei';
import { mat4GetAxes } from '../../kinematics/math.js';
import { SceneLabel3D } from '../../components/three/SceneOverlayContext.jsx';

const AXIS_LEN = 0.22;

/**
 * Renders coordinate frame triads (X red, Y green, Z blue) at every DH frame in fk(q).frames.
 * Uses exact robotics Z-up matrices because RoboScene wraps children in Rx(-90 deg).
 */
export default function DhFrames3D({ frames = [], visible = true }) {
  if (!visible || !frames.length) return null;

  return (
    <group>
      {frames.map((mat, idx) => {
        const { origin, xAxis, yAxis, zAxis } = mat4GetAxes(mat);
        const o = [origin.x, origin.y, origin.z];
        const xEnd = [
          origin.x + xAxis.x * AXIS_LEN,
          origin.y + xAxis.y * AXIS_LEN,
          origin.z + xAxis.z * AXIS_LEN,
        ];
        const yEnd = [
          origin.x + yAxis.x * AXIS_LEN,
          origin.y + yAxis.y * AXIS_LEN,
          origin.z + yAxis.z * AXIS_LEN,
        ];
        const zEnd = [
          origin.x + zAxis.x * AXIS_LEN,
          origin.y + zAxis.y * AXIS_LEN,
          origin.z + zAxis.z * AXIS_LEN,
        ];

        // Offset slightly along Z so stacked frames remain distinguishable
        const labelPos = [
          origin.x + zAxis.x * 0.08,
          origin.y + zAxis.y * 0.08,
          origin.z + zAxis.z * 0.08 + idx * 0.015,
        ];

        return (
          <group key={idx}>
            <Line points={[o, xEnd]} color="#dc2626" lineWidth={2.5} />
            <Line points={[o, yEnd]} color="#16a34a" lineWidth={2.5} />
            <Line points={[o, zEnd]} color="#2563eb" lineWidth={2.5} />

            <mesh position={o}>
              <sphereGeometry args={[0.018, 12, 12]} />
              <meshBasicMaterial color="#0f172a" />
            </mesh>

            <SceneLabel3D position={labelPos}>
              <span className="rounded border border-slate-300 bg-white/95 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-900 shadow-sm whitespace-nowrap">
                F{idx}
              </span>
            </SceneLabel3D>
          </group>
        );
      })}
    </group>
  );
}
