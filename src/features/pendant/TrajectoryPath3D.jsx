import { Line } from '@react-three/drei';
import { SceneLabel3D } from '../../components/three/SceneOverlayContext.jsx';

const MOTION_COLORS = {
  ptp: '#0284c7',
  lin: '#059669',
  circ: '#d97706',
};

/**
 * Renders the planned 3D trajectory curve, optional PTP/LIN comparison curve,
 * unsafe red segments, and numbered waypoint beads inside RoboScene.
 */
export default function TrajectoryPath3D({
  waypoints = [],
  plan,
  comparePlan = null,
  motionType = 'ptp',
  activeWaypointIdx = null,
}) {
  const pathPts = plan?.pathPoints || [];
  const comparePts = comparePlan?.pathPoints || [];
  const hasUnsafe = (plan?.flags?.length || 0) > 0;
  const primaryColor = hasUnsafe ? '#dc2626' : MOTION_COLORS[motionType] || '#0284c7';

  return (
    <group>
      {/* Primary Trajectory Path */}
      {pathPts.length > 1 && (
        <Line points={pathPts} color={primaryColor} lineWidth={3} />
      )}

      {/* Optional Ghost Comparison Path (e.g., PTP curve vs LIN straight chord) */}
      {comparePts.length > 1 && (
        <Line
          points={comparePts}
          color="#64748b"
          lineWidth={2}
          dashed
          dashSize={0.07}
          gapSize={0.05}
        />
      )}

      {/* Waypoint Markers */}
      {waypoints.map((wp, idx) => {
        const isActive = activeWaypointIdx === idx;
        return (
          <group key={wp.id} position={[wp.position.x, wp.position.y, wp.position.z]}>
            <mesh>
              <sphereGeometry args={[isActive ? 0.042 : 0.03, 16, 16]} />
              <meshStandardMaterial
                color={isActive ? '#0284c7' : '#0f172a'}
                emissive={isActive ? '#0284c7' : '#000000'}
                emissiveIntensity={isActive ? 0.45 : 0}
                roughness={0.3}
              />
            </mesh>
            <SceneLabel3D position={[0, 0, 0.09]}>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold shadow-sm whitespace-nowrap ${
                  isActive
                    ? 'bg-sky-700 text-white'
                    : 'border border-slate-300 bg-white/95 text-slate-900'
                }`}
              >
                W{idx + 1} · {wp.name}
              </span>
            </SceneLabel3D>
          </group>
        );
      })}
    </group>
  );
}
