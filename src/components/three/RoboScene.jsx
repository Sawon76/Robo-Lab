import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getKinematics } from '../../kinematics/index.js';
import {
  createOverlayStore,
  SceneOverlayContext,
  SceneOverlayLayer,
} from './SceneOverlayContext.jsx';

/**
 * Detect software WebGL renderers (SwiftShader, llvmpipe, etc.) so pixel ratio and shadow cost
 * stay smooth without altering scene geometry or layout.
 */
const IS_SOFTWARE_GL = (() => {
  if (typeof document === 'undefined') return false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2') ||
      document.createElement('canvas').getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
})();

export const CAMERA_PRESETS = {
  '3d': { position: [3.65, 2.6, 3.65], target: [0, 0.85, 0] },
  zoom: { position: [2.25, 1.65, 2.25], target: [0, 0.85, 0] },
  top: { position: [0, 5.4, 0.02], target: [0, 0.85, 0] },
  front: { position: [0, 1.0, 5.1], target: [0, 0.85, 0] },
  side: { position: [5.1, 1.0, 0], target: [0, 0.85, 0] },
};

/**
 * Exposes the active WebGL canvas and camera to parent components (used by composite video recorder).
 */
function SceneHandleSync({ sceneContextRef }) {
  const { gl, camera } = useThree();
  useEffect(() => {
    if (sceneContextRef) {
      sceneContextRef.current = { webglCanvas: gl.domElement, camera };
    }
    return () => {
      if (sceneContextRef) {
        sceneContextRef.current = null;
      }
    };
  }, [gl, camera, sceneContextRef]);
  return null;
}

/**
 * Procedural PMREM studio environment map so PBR steel, aluminum, and bearings show crisp highlights
 * without external HDRI files.
 */
function StudioEnvironment() {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new RoomEnvironment();
    const renderTarget = pmrem.fromScene(envScene, 0.04);
    scene.environment = renderTarget.texture;
    envScene.dispose();
    pmrem.dispose();

    return () => {
      scene.environment = null;
      renderTarget.dispose();
    };
  }, [gl, scene]);

  return null;
}

/**
 * Smoothly damps camera to selected preset or tour/recording camera position,
 * cancelling automatic tracking if the user orbits/zooms manually.
 */
function CameraRig({ viewPreset, tourCameraPos, cameraSnapKey, controlsRef }) {
  const { camera } = useThree();
  const animatingRef = useRef(false);
  const manualOverrideRef = useRef(false);
  const goalPos = useMemo(() => new THREE.Vector3(), []);
  const goalTarget = useMemo(() => new THREE.Vector3(0, 0.85, 0), []);

  useEffect(() => {
    manualOverrideRef.current = false;
    const preset = CAMERA_PRESETS[viewPreset] || CAMERA_PRESETS['3d'];
    goalPos.set(...preset.position);
    goalTarget.set(...preset.target);
    animatingRef.current = true;
  }, [viewPreset, goalPos, goalTarget]);

  // Snap camera cleanly when starting recording or restarting task
  useEffect(() => {
    if (!cameraSnapKey) return;
    manualOverrideRef.current = false;
    if (tourCameraPos && controlsRef.current) {
      camera.position.set(...tourCameraPos);
      controlsRef.current.target.set(0, 0.85, 0);
      controlsRef.current.update();
      animatingRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraSnapKey]);

  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return undefined;
    const cancelAnimation = () => {
      animatingRef.current = false;
      manualOverrideRef.current = true;
    };
    ctrl.addEventListener('start', cancelAnimation);
    return () => {
      ctrl.removeEventListener('start', cancelAnimation);
    };
  }, [controlsRef]);

  useFrame((_, delta) => {
    if (!controlsRef.current) return;
    const dt = Math.min(delta, 0.05);

    if (tourCameraPos && !manualOverrideRef.current) {
      goalPos.set(...tourCameraPos);
      goalTarget.set(0, 0.85, 0);
      const lambda = 5.5;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, goalPos.x, lambda, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, goalPos.y, lambda, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, goalPos.z, lambda, dt);
      controlsRef.current.target.x = THREE.MathUtils.damp(
        controlsRef.current.target.x,
        goalTarget.x,
        lambda,
        dt
      );
      controlsRef.current.target.y = THREE.MathUtils.damp(
        controlsRef.current.target.y,
        goalTarget.y,
        lambda,
        dt
      );
      controlsRef.current.target.z = THREE.MathUtils.damp(
        controlsRef.current.target.z,
        goalTarget.z,
        lambda,
        dt
      );
      controlsRef.current.update();
      return;
    }

    if (!animatingRef.current) return;
    const lambda = 7;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, goalPos.x, lambda, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, goalPos.y, lambda, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, goalPos.z, lambda, dt);

    controlsRef.current.target.x = THREE.MathUtils.damp(
      controlsRef.current.target.x,
      goalTarget.x,
      lambda,
      dt
    );
    controlsRef.current.target.y = THREE.MathUtils.damp(
      controlsRef.current.target.y,
      goalTarget.y,
      lambda,
      dt
    );
    controlsRef.current.target.z = THREE.MathUtils.damp(
      controlsRef.current.target.z,
      goalTarget.z,
      lambda,
      dt
    );
    controlsRef.current.update();

    if (
      camera.position.distanceTo(goalPos) < 0.01 &&
      controlsRef.current.target.distanceTo(goalTarget) < 0.01
    ) {
      camera.position.copy(goalPos);
      controlsRef.current.target.copy(goalTarget);
      controlsRef.current.update();
      animatingRef.current = false;
    }
  });

  return null;
}

/**
 * Simple 2D SVG fallback rendered automatically if WebGL is unavailable or context is lost.
 */
function WebGLFallback({ robotId, q }) {
  const kin = getKinematics(robotId);
  const { position } = kin.fk(q);

  const scale = 70;
  const cx = 160;
  const cy = 120;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-slate-100 p-6 text-center">
      <div className="text-sm font-semibold text-slate-900">
        3D WebGL Viewport Unavailable — Showing 2D Projection Fallback
      </div>
      <p className="mt-1 text-xs text-slate-600 max-w-md">
        Your browser or device currently has WebGL disabled. Kinematics remain active below.
      </p>
      <svg
        viewBox="0 0 320 220"
        className="mt-4 w-full max-w-sm rounded-lg border border-slate-200 bg-white"
        aria-label="Top-down 2D wrist projection"
      >
        <line x1="20" y1={cy} x2="300" y2={cy} stroke="#e2e8f0" strokeWidth="1" />
        <line x1={cx} y1="20" x2={cx} y2="200" stroke="#e2e8f0" strokeWidth="1" />
        <circle cx={cx} cy={cy} r="5" fill="#334155" />
        <line
          x1={cx}
          y1={cy}
          x2={cx + position.x * scale}
          y2={cy - position.y * scale}
          stroke="#0284c7"
          strokeWidth="2.5"
        />
        <circle
          cx={cx + position.x * scale}
          cy={cy - position.y * scale}
          r="6"
          fill="#d97706"
        />
        <text x="14" y="24" fontSize="10" fill="#475569">
          Top-Down XY: ({position.x.toFixed(2)}, {position.y.toFixed(2)}) m · Z: {position.z.toFixed(2)} m
        </text>
      </svg>
    </div>
  );
}

class CanvasErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export default function RoboScene({
  robotId,
  q,
  viewPreset = '3d',
  tourCameraPos = null,
  cameraSnapKey = 0,
  onClearSelection,
  sceneContextRef,
  children,
}) {
  const controlsRef = useRef(null);
  const [contextLost, setContextLost] = useState(false);
  const overlayStore = useMemo(() => createOverlayStore(), []);

  const webglSupported = useMemo(() => {
    if (typeof document === 'undefined') return false;
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      return false;
    }
  }, []);

  const fallbackEl = <WebGLFallback robotId={robotId} q={q} />;

  if (!webglSupported || contextLost) {
    return fallbackEl;
  }

  return (
    <CanvasErrorBoundary fallback={fallbackEl}>
      <div className="relative h-full w-full">
        <Canvas
        shadows={!IS_SOFTWARE_GL}
        dpr={IS_SOFTWARE_GL ? 1 : [1, 2]}
        camera={{ position: CAMERA_PRESETS['3d'].position, fov: 42, near: 0.05, far: 60 }}
        gl={{
          antialias: !IS_SOFTWARE_GL,
          localClippingEnabled: true,
          preserveDrawingBuffer: true,
          powerPreference: 'high-performance',
        }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
          const dom = gl.domElement;
          const handleLost = (e) => {
            e.preventDefault();
            setContextLost(true);
          };
          const handleRestored = () => {
            setContextLost(false);
          };
          dom.addEventListener('webglcontextlost', handleLost, false);
          dom.addEventListener('webglcontextrestored', handleRestored, false);
        }}
        onPointerMissed={() => {
          if (onClearSelection) onClearSelection();
        }}
        style={{ touchAction: 'none' }}
        className="h-full w-full touch-none select-none"
      >
        <color attach="background" args={['#f1f5f9']} />
        <fog attach="fog" args={['#f1f5f9', 14, 32]} />

        <SceneHandleSync sceneContextRef={sceneContextRef} />
        <StudioEnvironment />

        {/* Three-point studio lighting rig */}
        <hemisphereLight args={['#e0f2fe', '#cbd5e1', 0.55]} />
        <directionalLight
          position={[4.5, 6.5, 4.5]}
          intensity={1.55}
          color="#fff7ed"
          castShadow={!IS_SOFTWARE_GL}
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-near={0.5}
          shadow-camera-far={20}
          shadow-camera-left={-3}
          shadow-camera-right={3}
          shadow-camera-top={3}
          shadow-camera-bottom={-3}
          shadow-bias={-0.0005}
          shadow-normalBias={0.02}
        />
        <directionalLight position={[-4, 3, -3]} intensity={0.45} color="#dbeafe" />

        {/* Floor Grid & Shadow Receiver */}
        <gridHelper args={[6, 24, '#94a3b8', '#e2e8f0']} position={[0, 0.001, 0]} />
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
          receiveShadow
          onClick={(e) => {
            e.stopPropagation();
            if (onClearSelection) onClearSelection();
          }}
        >
          <planeGeometry args={[18, 18]} />
          <shadowMaterial transparent opacity={0.18} />
        </mesh>

        {/*
          Robotics Z-up coordinate frame mapped into Three.js Y-up via Rx(-90 deg):
          Robotics +X -> Three +X (Right)
          Robotics +Y -> Three -Z (Depth)
          Robotics +Z -> Three +Y (Vertical Up)
        */}
        <group rotation={[-Math.PI / 2, 0, 0]}>
          {/* World origin axes triad (X red, Y green, Z blue up) */}
          <axesHelper args={[0.45]} />
          <SceneOverlayContext.Provider value={overlayStore}>
            {children}
          </SceneOverlayContext.Provider>
        </group>

        <OrbitControls
          ref={controlsRef}
          makeDefault
          enablePan={false}
          enableZoom
          enableRotate
          enableDamping={!IS_SOFTWARE_GL}
          dampingFactor={0.08}
          minDistance={1.2}
          maxDistance={11}
          maxPolarAngle={Math.PI * 0.495}
          target={[0, 0.85, 0]}
          touches={{
            ONE: THREE.TOUCH.ROTATE,
            TWO: THREE.TOUCH.DOLLY_PAN,
          }}
          mouseButtons={{
            LEFT: THREE.MOUSE.ROTATE,
            MIDDLE: THREE.MOUSE.DOLLY,
            RIGHT: THREE.MOUSE.ROTATE,
          }}
        />
        <CameraRig
          viewPreset={viewPreset}
          tourCameraPos={tourCameraPos}
          cameraSnapKey={cameraSnapKey}
          controlsRef={controlsRef}
        />
      </Canvas>
      <SceneOverlayLayer store={overlayStore} />
    </div>
    </CanvasErrorBoundary>
  );
}
