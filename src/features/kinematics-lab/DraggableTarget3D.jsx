import { useEffect, useRef, useState } from 'react';
import { Line, TransformControls } from '@react-three/drei';
import { clamp } from '../../kinematics/math.js';
import { SceneLabel3D } from '../../components/three/SceneOverlayContext.jsx';

/**
 * Interactive 3D IK Target Marker inside RoboScene's Z-up robotics frame.
 * Students can drag the 3-axis gizmo directly in 3D space to solve IK live.
 */
export default function DraggableTarget3D({
  target,
  reachable = true,
  visible = true,
  labelPrefix = 'Target',
  onChangeTarget,
  onDragStart,
  onDragEnd,
}) {
  const [targetObj, setTargetObj] = useState(null);
  const draggingRef = useRef(false);

  // Sync external numeric edits into the 3D handle when the user is not actively dragging
  useEffect(() => {
    if (targetObj && !draggingRef.current) {
      targetObj.position.set(target.x, target.y, target.z);
    }
  }, [targetObj, target.x, target.y, target.z]);

  if (!visible) return null;

  const markerColor = reachable ? '#059669' : '#dc2626';

  return (
    <group>
      <group
        ref={setTargetObj}
        position={[target.x, target.y, target.z]}
      >
        <mesh>
          <sphereGeometry args={[0.05, 20, 20]} />
          <meshStandardMaterial
            color={markerColor}
            emissive={markerColor}
            emissiveIntensity={0.35}
            roughness={0.25}
          />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.08, 16, 16]} />
          <meshBasicMaterial
            color={markerColor}
            wireframe
            transparent
            opacity={0.45}
          />
        </mesh>
        <SceneLabel3D position={[0, 0, 0.13]}>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-white shadow-sm whitespace-nowrap ${
              reachable ? 'bg-emerald-700' : 'bg-red-600'
            }`}
          >
            {labelPrefix} ({target.x.toFixed(2)}, {target.y.toFixed(2)}, {target.z.toFixed(2)})
          </span>
        </SceneLabel3D>
      </group>

      {/* Vertical drop line to floor Z=0 so 3D depth is unambiguous */}
      <Line
        points={[
          [target.x, target.y, 0.005],
          [target.x, target.y, target.z],
        ]}
        color={markerColor}
        lineWidth={1.5}
        dashed
        dashSize={0.05}
        gapSize={0.04}
      />

      {targetObj && (
        <TransformControls
          object={targetObj}
          mode="translate"
          size={0.62}
          onMouseDown={() => {
            draggingRef.current = true;
            onDragStart?.();
          }}
          onMouseUp={() => {
            draggingRef.current = false;
            onDragEnd?.();
          }}
          onObjectChange={() => {
            if (!targetObj) return;
            const x = Number(clamp(targetObj.position.x, -2.2, 2.2).toFixed(3));
            const y = Number(clamp(targetObj.position.y, -2.2, 2.2).toFixed(3));
            const z = Number(clamp(targetObj.position.z, 0.05, 2.2).toFixed(3));
            targetObj.position.set(x, y, z);
            onChangeTarget({ x, y, z });
          }}
        />
      )}
    </group>
  );
}
