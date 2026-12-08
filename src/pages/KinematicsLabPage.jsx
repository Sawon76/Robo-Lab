import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Axis3d,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Maximize2,
  Minimize2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { getKinematics } from '../kinematics/index.js';
import { getRobotConfig, ROBOT_LIST } from '../robots/index.js';
import { useAppStore } from '../store/useAppStore.js';
import { JOINT_COLORS } from '../constants/jointColors.js';
import RoboScene from '../components/three/RoboScene.jsx';
import WorkEnvelope from '../features/envelope/WorkEnvelope.jsx';
import JointSliders from '../components/JointSliders.jsx';
import KatexMath from '../components/KatexMath.jsx';
import DhFrames3D from '../features/kinematics-lab/DhFrames3D.jsx';
import DraggableTarget3D from '../features/kinematics-lab/DraggableTarget3D.jsx';
import {
  buildFkLatex,
  getDofExplanation,
  getIkPresets,
  getSingularityTestPoses,
  matrixToLatex,
} from '../features/kinematics-lab/kinematicsFormulas.js';

const VIEW_PRESETS = [
  { id: '3d', label: '3D' },
  { id: 'top', label: 'Top' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
];

const ENVELOPE_MODES = [
  { id: 'off', label: 'Off' },
  { id: 'curve', label: '1. Curve' },
  { id: 'surface', label: '2. Surface' },
  { id: 'volume', label: '3. Volume' },
];

const ANALYSIS_TABS = [
  { id: 'dh', label: 'DH Table & 4×4 Matrices' },
  { id: 'jacobian', label: 'Jacobian & Singularities' },
  { id: 'dof', label: 'DOF (Gruebler–Kutzbach)' },
];

function isNonIdentity(mat) {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const expected = r === c ? 1 : 0;
      if (Math.abs(mat[r][c] - expected) > 1e-9) return true;
    }
  }
  return false;
}

export default function KinematicsLabPage() {
  const { robotId: routeRobotId } = useParams();
  const navigate = useNavigate();

  const robotConfig = getRobotConfig(routeRobotId || 'articulated');
  const robotId = robotConfig.id;
  const RobotModel = robotConfig.Model;
  const kin = getKinematics(robotId);

  const jointsByRobot = useAppStore((s) => s.jointsByRobot);
  const setJointValue = useAppStore((s) => s.setJointValue);
  const setAllJoints = useAppStore((s) => s.setAllJoints);
  const resetRobotHome = useAppStore((s) => s.resetRobotHome);

  const activeQ = jointsByRobot[robotId];

  const [labMode, setLabMode] = useState('ik'); // 'fk' | 'ik'
  const [analysisTab, setAnalysisTab] = useState('dh');
  const [viewPreset, setViewPreset] = useState('3d');
  const [showFrames, setShowFrames] = useState(true);
  const [showGhosts, setShowGhosts] = useState(true);
  const [envelopeMode, setEnvelopeMode] = useState('off');
  const [hudControlsOpen, setHudControlsOpen] = useState(false);

  // Full screen state
  const stageContainerRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // IK Target coordinates (initialised to the robot's home wrist position)
  const [target, setTarget] = useState(() => ({ ...kin.fk(activeQ).position }));
  const [selectedSolutionIdx, setSelectedSolutionIdx] = useState(0);

  // Sync native fullscreen & Escape fallback
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setIsFullscreen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && isFullscreen && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  const toggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      setHudControlsOpen(true);
      try {
        if (stageContainerRef.current?.requestFullscreen) {
          await stageContainerRef.current.requestFullscreen();
        }
      } catch {
        // Iframe fallback via fixed inset-0
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
    }
  };

  // When robot switches, sync target to current robot wrist position and reset branch index
  useEffect(() => {
    const pos = getKinematics(robotId).fk(jointsByRobot[robotId]).position;
    setTarget({
      x: Number(pos.x.toFixed(3)),
      y: Number(pos.y.toFixed(3)),
      z: Number(pos.z.toFixed(3)),
    });
    setSelectedSolutionIdx(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [robotId]);

  const fkOut = useMemo(() => kin.fk(activeQ), [kin, activeQ]);
  const jacOut = useMemo(() => kin.jacobian(activeQ), [kin, activeQ]);
  const fkLatex = useMemo(() => buildFkLatex(robotId, activeQ), [robotId, activeQ]);
  const dofInfo = useMemo(() => getDofExplanation(robotId), [robotId]);
  const ikPresets = useMemo(() => getIkPresets(robotId), [robotId]);
  const singularityPoses = useMemo(() => getSingularityTestPoses(robotId), [robotId]);

  const ikResult = useMemo(() => kin.ik(target), [kin, target]);

  // Keep active arm aligned with chosen IK branch whenever IK target moves in IK mode
  const applyTargetAndSolve = (nextTarget, preferredIdx = selectedSolutionIdx) => {
    setTarget(nextTarget);
    const res = kin.ik(nextTarget);
    if (res.reachable && res.solutions.length > 0) {
      const idx = Math.min(preferredIdx, res.solutions.length - 1);
      setSelectedSolutionIdx(idx);
      setAllJoints(robotId, res.solutions[idx].q);
    }
  };

  const handleFkJointChange = (idx, val) => {
    const nextQ = [...activeQ];
    nextQ[idx] = val;
    setJointValue(robotId, idx, val);
    const pos = kin.fk(nextQ).position;
    setTarget({
      x: Number(pos.x.toFixed(3)),
      y: Number(pos.y.toFixed(3)),
      z: Number(pos.z.toFixed(3)),
    });
  };

  const handleApplyPose = (poseQ) => {
    setAllJoints(robotId, poseQ);
    const pos = kin.fk(poseQ).position;
    setTarget({
      x: Number(pos.x.toFixed(3)),
      y: Number(pos.y.toFixed(3)),
      z: Number(pos.z.toFixed(3)),
    });
  };

  // Other valid IK branches rendered simultaneously as translucent ghost arms
  const ghostSolutions = useMemo(() => {
    if (labMode !== 'ik' || !showGhosts || !ikResult.reachable) return [];
    const primaryIdx = Math.min(selectedSolutionIdx, ikResult.solutions.length - 1);
    return ikResult.solutions.filter((_, idx) => idx !== primaryIdx);
  }, [labMode, showGhosts, ikResult, selectedSolutionIdx]);

  const hasSingularity = jacOut.singularities.length > 0;
  const showBaseTransform = useMemo(
    () => isNonIdentity(fkOut.baseTransform),
    [fkOut.baseTransform]
  );

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-5 space-y-5">
      {/* Header + Robot Switcher */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Kinematics Lab · {robotConfig.name} ({robotConfig.configuration})
          </h1>
          <p className="text-sm text-slate-600">
            Explore Forward &amp; Inverse Kinematics, Standard DH matrices, 3D joint frames, DOF, and Jacobians.
          </p>
        </div>

        <nav
          aria-label="Robot configurations"
          className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1"
        >
          {ROBOT_LIST.map((r) => {
            const active = r.id === robotId;
            return (
              <Link
                key={r.id}
                to={`/kinematics/${r.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(`/kinematics/${r.id}`);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {r.name} ({r.configuration})
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Main Two-Column Lab Workspace */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: 3D Viewport with Ghost Branches, Draggable IK Target & DH Frames */}
        <section className="lg:col-span-7 space-y-3">
          <div
            ref={stageContainerRef}
            className={
              isFullscreen
                ? 'fixed inset-0 z-50 bg-slate-100'
                : 'relative h-[420px] sm:h-[500px] lg:h-[560px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100'
            }
          >
            <RoboScene robotId={robotId} q={activeQ} viewPreset={viewPreset}>
              {/* Primary Solid Arm */}
              <RobotModel q={activeQ} opacity={1} />

              {/* Simultaneous Ghost Arms for Alternative Valid IK Solutions */}
              {ghostSolutions.map((sol, idx) => (
                <RobotModel key={`${sol.label}-${idx}`} q={sol.q} opacity={0.26} />
              ))}

              {/* Toggleable 3D DH Coordinate Frames */}
              <DhFrames3D frames={fkOut.frames} visible={showFrames} />

              {/* Draggable 3D IK Target Marker */}
              <DraggableTarget3D
                target={target}
                reachable={ikResult.reachable}
                visible={labMode === 'ik'}
                onChangeTarget={(nextT) => applyTargetAndSolve(nextT)}
              />

              {/* Optional Work Envelope Sweep Overlay */}
              <WorkEnvelope robotId={robotId} q={activeQ} mode={envelopeMode} />
            </RoboScene>

            {/* Top HUD: Camera Views, Robot/Mode Switcher (Fullscreen), Lab Overlays & Full Screen Toggle */}
            <div className="absolute top-3 left-3 right-3 z-20 flex items-start justify-between gap-2 pointer-events-none">
              <div className="flex flex-col items-start gap-2 pointer-events-auto">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label="Camera views"
                    className="inline-flex gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
                  >
                    {VIEW_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setViewPreset(preset.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          viewPreset === preset.id
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {isFullscreen && (
                    <>
                      <div
                        role="group"
                        aria-label="Switch robot configuration"
                        className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
                      >
                        {ROBOT_LIST.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => navigate(`/kinematics/${r.id}`)}
                            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                              r.id === robotId
                                ? 'bg-sky-700 text-white'
                                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            {r.name}
                          </button>
                        ))}
                      </div>

                      <div
                        role="group"
                        aria-label="Kinematics mode"
                        className="inline-flex gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
                      >
                        <button
                          type="button"
                          onClick={() => setLabMode('fk')}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            labMode === 'fk'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          FK (q → p)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLabMode('ik');
                            applyTargetAndSolve({
                              x: Number(fkOut.position.x.toFixed(3)),
                              y: Number(fkOut.position.y.toFixed(3)),
                              z: Number(fkOut.position.z.toFixed(3)),
                            });
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            labMode === 'ik'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          IK (p → q)
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
                    <button
                      type="button"
                      onClick={() => setShowFrames((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        showFrames
                          ? 'bg-sky-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Axis3d className="h-3.5 w-3.5" />
                      <span>DH Frames</span>
                    </button>

                    {labMode === 'ik' && (
                      <button
                        type="button"
                        onClick={() => setShowGhosts((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          showGhosts
                            ? 'bg-sky-700 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Ghost Branches</span>
                      </button>
                    )}
                  </div>

                  <div
                    role="group"
                    aria-label="Work envelope sweep"
                    className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
                  >
                    <span className="px-1.5 text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                      Envelope
                    </span>
                    {ENVELOPE_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setEnvelopeMode(m.id)}
                        className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          envelopeMode === m.id
                            ? 'bg-sky-700 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pointer-events-auto">
                {showFrames && (
                  <div className="hidden sm:flex rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm items-center gap-2.5">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-red-600" />X
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-green-600" />Y
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-blue-600" />Z
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                  <span>{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
                </button>
              </div>
            </div>

            {/* Bottom HUD: Left Collapsible FK/IK Controller + Right Branch/Telemetry Status */}
            <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 pointer-events-none">
              {/* Bottom-Left: Collapsible FK Joint Sliders or IK Target/Branch Controller */}
              <div className="pointer-events-auto w-full sm:w-80 rounded-xl border border-slate-200 bg-white shadow-md">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => setHudControlsOpen((o) => !o)}
                    className="flex items-center gap-1.5 text-left text-xs font-semibold text-slate-900"
                  >
                    {hudControlsOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                    ) : (
                      <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                    )}
                    <span>{labMode === 'fk' ? 'FK Joints' : 'IK Target & Branches'}</span>
                    <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
                      ({fkOut.position.x.toFixed(2)}, {fkOut.position.y.toFixed(2)},{' '}
                      {fkOut.position.z.toFixed(2)}) m
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetRobotHome(robotId);
                      const homeQ = robotConfig.joints.map((j) => j.home);
                      const pos = kin.fk(homeQ).position;
                      setTarget({
                        x: Number(pos.x.toFixed(3)),
                        y: Number(pos.y.toFixed(3)),
                        z: Number(pos.z.toFixed(3)),
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-sky-700 hover:bg-sky-50 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Home</span>
                  </button>
                </div>

                {hudControlsOpen && (
                  <div className="border-t border-slate-100 px-3 py-2.5 space-y-2.5">
                    {labMode === 'fk' ? (
                      robotConfig.joints.map((joint, idx) => {
                        const color = JOINT_COLORS[idx];
                        const val = activeQ[idx] ?? joint.home;
                        const step = joint.type === 'R' ? 0.5 : 0.01;
                        return (
                          <div key={joint.key} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <label
                                htmlFor={`kin-hud-joint-${joint.key}`}
                                className="flex items-center gap-1.5 font-semibold text-slate-700"
                              >
                                <span
                                  className="inline-block rounded px-1 py-0.2 text-[10px] font-bold text-white"
                                  style={{ backgroundColor: color.hex }}
                                >
                                  {color.tag}
                                </span>
                                <span>{joint.symbol}</span>
                              </label>
                              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                {val.toFixed(joint.type === 'R' ? 1 : 2)} {joint.unit}
                              </span>
                            </div>
                            <input
                              id={`kin-hud-joint-${joint.key}`}
                              type="range"
                              min={joint.min}
                              max={joint.max}
                              step={step}
                              value={val}
                              onChange={(e) => handleFkJointChange(idx, Number(e.target.value))}
                              className="w-full h-1.5 cursor-pointer"
                              style={{ accentColor: color.hex }}
                            />
                          </div>
                        );
                      })
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-1.5">
                          {['x', 'y', 'z'].map((axis) => (
                            <div key={axis} className="space-y-0.5">
                              <span className="block text-[10px] font-semibold uppercase text-slate-500">
                                {axis} (m)
                              </span>
                              <input
                                type="number"
                                step={0.05}
                                min={-2.2}
                                max={2.2}
                                value={target[axis]}
                                onChange={(e) => {
                                  const v = parseFloat(e.target.value);
                                  if (Number.isFinite(v)) {
                                    applyTargetAndSolve({ ...target, [axis]: v });
                                  }
                                }}
                                className="w-full rounded border border-slate-300 px-1.5 py-1 font-mono text-[11px] font-semibold text-slate-900 tabular-nums"
                              />
                            </div>
                          ))}
                        </div>

                        {ikResult.reachable ? (
                          <div className="flex flex-wrap gap-1">
                            {ikResult.solutions.map((sol, idx) => {
                              const active =
                                Math.min(selectedSolutionIdx, ikResult.solutions.length - 1) === idx;
                              return (
                                <button
                                  key={`${sol.label}-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    setSelectedSolutionIdx(idx);
                                    setAllJoints(robotId, sol.q);
                                  }}
                                  className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                                    active
                                      ? 'border-sky-700 bg-sky-700 text-white'
                                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  {sol.label}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="rounded bg-red-50 px-2 py-1 text-[11px] font-medium text-red-800">
                            {ikResult.reasons[0] || 'Target unreachable'}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom-Right: Live Manipulability / Singularity & IK Status */}
              <div className="pointer-events-auto rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm text-xs space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-semibold text-slate-700">
                    |det(J<sub>v</sub>)|:
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      hasSingularity ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {jacOut.manipulability.toFixed(4)}
                  </span>
                  {labMode === 'ik' && (
                    <>
                      <span className="text-slate-300">|</span>
                      <span className="text-[11px] font-medium text-slate-600">
                        Drag 3D gizmo · {ikResult.solutions.length} branch
                        {ikResult.solutions.length === 1 ? '' : 'es'}
                      </span>
                    </>
                  )}
                </div>
                {hasSingularity && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{jacOut.singularities[0].message}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Right: FK / IK Interactive Controls & Live KaTeX Equations */}
        <aside className="lg:col-span-5 space-y-4">
          {/* Mode Switcher: FK vs IK */}
          <div
            role="tablist"
            aria-label="Kinematics mode"
            className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={labMode === 'fk'}
              onClick={() => setLabMode('fk')}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                labMode === 'fk'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Forward Kinematics (q → p)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={labMode === 'ik'}
              onClick={() => {
                setLabMode('ik');
                applyTargetAndSolve({
                  x: Number(fkOut.position.x.toFixed(3)),
                  y: Number(fkOut.position.y.toFixed(3)),
                  z: Number(fkOut.position.z.toFixed(3)),
                });
              }}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                labMode === 'ik'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Inverse Kinematics (p → q)
            </button>
          </div>

          {labMode === 'fk' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <JointSliders
                  joints={robotConfig.joints}
                  values={activeQ}
                  onChange={handleFkJointChange}
                  onResetHome={() => {
                    resetRobotHome(robotId);
                    const homeQ = robotConfig.joints.map((j) => j.home);
                    const pos = kin.fk(homeQ).position;
                    setTarget({
                      x: Number(pos.x.toFixed(3)),
                      y: Number(pos.y.toFixed(3)),
                      z: Number(pos.z.toFixed(3)),
                    });
                  }}
                  examples={robotConfig.examples}
                  onApplyExample={handleApplyPose}
                />
              </div>

              {/* Live KaTeX FK Equations */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="text-sm font-semibold text-slate-900">
                  Live Forward Kinematics Equations
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2 text-slate-900">
                  {fkLatex.symbolic.map((expr, i) => (
                    <div key={i} className="text-xs sm:text-sm">
                      <KatexMath latex={expr} displayMode={false} />
                    </div>
                  ))}
                </div>
                <div className="text-xs font-semibold text-slate-600">
                  With Current Joint Values Substituted:
                </div>
                <div className="rounded-lg bg-sky-50/70 border border-sky-200 p-3 space-y-2 text-slate-900">
                  {fkLatex.substituted.map((expr, i) => (
                    <div key={i} className="text-xs sm:text-sm">
                      <KatexMath latex={expr} displayMode={false} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Target Coordinate Inputs & Presets */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <Crosshair className="h-4 w-4 text-emerald-700" />
                    <span>Target Wrist Position (m)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      applyTargetAndSolve({
                        x: Number(fkOut.position.x.toFixed(3)),
                        y: Number(fkOut.position.y.toFixed(3)),
                        z: Number(fkOut.position.z.toFixed(3)),
                      })
                    }
                    className="text-xs font-medium text-sky-700 hover:text-sky-900"
                  >
                    Snap to Wrist
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {['x', 'y', 'z'].map((axis) => (
                    <div key={axis} className="space-y-1">
                      <label
                        htmlFor={`ik-target-${axis}`}
                        className="block text-xs font-semibold uppercase text-slate-600"
                      >
                        {axis} (m)
                      </label>
                      <input
                        id={`ik-target-${axis}`}
                        type="number"
                        step={0.05}
                        min={-2.2}
                        max={2.2}
                        value={target[axis]}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            applyTargetAndSolve({ ...target, [axis]: v });
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {ikPresets.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyTargetAndSolve({ ...preset.target }, 0)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* IK Solutions & Reachability Explanation */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    IK Solutions &amp; Branch Analysis
                  </span>
                  {ikResult.reachable ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 border border-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Reachable ({ikResult.solutions.length})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-800 border border-red-200">
                      <XCircle className="h-3.5 w-3.5" />
                      Unreachable
                    </span>
                  )}
                </div>

                {ikResult.reachable ? (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-600">
                      Click any branch to make it the active solid arm. Alternative branches appear simultaneously as translucent ghost arms.
                    </p>
                    {ikResult.solutions.map((sol, idx) => {
                      const active =
                        Math.min(selectedSolutionIdx, ikResult.solutions.length - 1) === idx;
                      return (
                        <button
                          key={`${sol.label}-${idx}`}
                          type="button"
                          onClick={() => {
                            setSelectedSolutionIdx(idx);
                            setAllJoints(robotId, sol.q);
                          }}
                          className={`w-full rounded-lg border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-sky-600 bg-sky-50/80'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {sol.label}
                            </span>
                            <span className="text-[11px] font-medium text-sky-700">
                              {active ? 'Active Solid Arm' : 'Ghost Preview (Click to Select)'}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-2 font-mono text-[11px] text-slate-700 tabular-nums">
                            {robotConfig.joints.map((j, jIdx) => (
                              <span
                                key={j.key}
                                className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5"
                              >
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: JOINT_COLORS[jIdx].hex }}
                                />
                                {j.symbol} = {sol.q[jIdx].toFixed(j.type === 'R' ? 2 : 3)} {j.unit}
                              </span>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-1.5">
                    <div className="text-xs font-semibold text-red-900">
                      Why Target ({target.x.toFixed(2)}, {target.y.toFixed(2)}, {target.z.toFixed(2)}) m Is Unreachable:
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-red-800">
                      {ikResult.reasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {ikResult.rejected.length > 0 && (
                  <div className="border-t border-slate-100 pt-2.5 space-y-1.5">
                    <div className="text-xs font-semibold text-slate-700">
                      Rejected Branches (Outside Joint Limits):
                    </div>
                    {ikResult.rejected.map((rej, idx) => (
                      <div
                        key={idx}
                        className="rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700 space-y-0.5"
                      >
                        <div className="font-semibold text-slate-900">
                          {rej.label} ({rej.q.map((v, jIdx) => `${robotConfig.joints[jIdx].symbol}=${v.toFixed(1)}`).join(', ')})
                        </div>
                        <div className="text-red-700">{rej.reasons.join(' · ')}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom Analytical Section: DH Table & Matrices | Jacobian & Singularities | DOF */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div
          role="tablist"
          aria-label="Analytical kinematics panels"
          className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 px-4 py-2"
        >
          {ANALYSIS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={analysisTab === tab.id}
              onClick={() => setAnalysisTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                analysisTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-4 sm:p-5">
          {analysisTab === 'dh' && (
            <div className="space-y-5">
              {/* Standard DH Parameter Table */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Standard Denavit–Hartenberg (DH) Parameter Table
                  </h2>
                  <div className="text-xs text-slate-600">
                    <KatexMath latex="A_i = R_z(\theta_i)\,T_z(d_i)\,T_x(a_i)\,R_x(\alpha_i)" />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Link / Joint</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">θᵢ (°)</th>
                        <th className="px-3 py-2">dᵢ (m)</th>
                        <th className="px-3 py-2">aᵢ (m)</th>
                        <th className="px-3 py-2">αᵢ (°)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {fkOut.dhTable.map((row, idx) => (
                        <tr key={row.joint} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-sans font-semibold text-slate-900 flex items-center gap-2">
                            <span
                              className="inline-block rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                              style={{ backgroundColor: JOINT_COLORS[idx].hex }}
                            >
                              J{idx + 1}
                            </span>
                            <span>{row.joint}</span>
                          </td>
                          <td className="px-3 py-2 font-sans text-slate-700">
                            {row.type === 'R' ? 'Revolute (θᵢ)' : 'Prismatic (dᵢ)'}
                          </td>
                          <td
                            className={`px-3 py-2 ${
                              row.type === 'R' ? 'font-bold text-sky-700' : 'text-slate-700'
                            }`}
                          >
                            {row.thetaDeg.toFixed(2)}
                          </td>
                          <td
                            className={`px-3 py-2 ${
                              row.type === 'P' ? 'font-bold text-emerald-700' : 'text-slate-700'
                            }`}
                          >
                            {row.d.toFixed(3)}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{row.a.toFixed(3)}</td>
                          <td className="px-3 py-2 text-slate-700">{row.alphaDeg.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Individual Link Matrices & Product T_0^3 */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  4×4 Homogeneous Transformation Matrices
                </h3>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  {showBaseTransform && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700">
                        Base Frame <KatexMath latex="T_{\text{world}}^0" />
                      </div>
                      <div className="text-[11px] overflow-x-auto">
                        <KatexMath latex={matrixToLatex(fkOut.baseTransform, 2)} />
                      </div>
                    </div>
                  )}
                  {fkOut.linkMatrices.map((mat, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5"
                    >
                      <div className="text-xs font-semibold text-slate-700">
                        Link {idx + 1} <KatexMath latex={`A_${idx + 1}`} />
                      </div>
                      <div className="text-[11px] overflow-x-auto">
                        <KatexMath latex={matrixToLatex(mat, 3)} />
                      </div>
                    </div>
                  ))}
                  <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 space-y-1.5">
                    <div className="text-xs font-semibold text-sky-900">
                      Product{' '}
                      <KatexMath
                        latex={
                          showBaseTransform
                            ? 'T_{\\text{world}}^3 = T_{\\text{world}}^0 A_1 A_2 A_3'
                            : 'T_0^3 = A_1 A_2 A_3'
                        }
                      />
                    </div>
                    <div className="text-[11px] overflow-x-auto">
                      <KatexMath latex={matrixToLatex(fkOut.endEffectorTransform, 3)} />
                    </div>
                    <div className="text-[11px] font-mono text-sky-900 pt-1 border-t border-sky-200/70">
                      Col 4 = ({fkOut.endEffectorTransform[0][3].toFixed(3)},{' '}
                      {fkOut.endEffectorTransform[1][3].toFixed(3)},{' '}
                      {fkOut.endEffectorTransform[2][3].toFixed(3)}) m
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {analysisTab === 'jacobian' && (
            <div className="grid gap-6 lg:grid-cols-12 items-start">
              <div className="lg:col-span-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Linear-Velocity Jacobian <KatexMath latex="J_v(q)" />
                  </h2>
                  <span className="text-xs text-slate-600">
                    <KatexMath latex="\dot{p} = J_v(q)\,\dot{q}" />
                  </span>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 overflow-x-auto">
                  <KatexMath
                    latex={`J_v = ${matrixToLatex(jacOut.matrix, 4)}`}
                    displayMode
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="text-slate-500">Determinant det(J_v)</div>
                    <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {jacOut.determinant.toFixed(4)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="text-slate-500">Manipulability w = |det(J_v)|</div>
                    <div
                      className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                        hasSingularity ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {jacOut.manipulability.toFixed(4)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Singularity Status &amp; Interactive Tests
                </h3>

                {hasSingularity ? (
                  <div className="space-y-2">
                    {jacOut.singularities.map((s, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-amber-300 bg-amber-50 p-3 flex items-start gap-2.5 text-xs text-amber-950"
                      >
                        <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold uppercase tracking-wide text-[11px] text-amber-800">
                            {s.severity === 'critical' ? 'Critical Singularity' : 'Near Singularity'}
                          </div>
                          <p className="mt-0.5">{s.message}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 flex items-start gap-2.5 text-xs text-emerald-950">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Well-Conditioned Workspace Region</div>
                      <p className="mt-0.5">
                        All three velocity columns are linearly independent (|det(J_v)| &gt; 0), so the wrist can move smoothly in any 3D direction.
                      </p>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 pt-1">
                  <div className="text-xs font-semibold text-slate-700">
                    Test Poses (Switch to FK or Observe Jacobian Live):
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {singularityPoses.map((pose) => (
                      <button
                        key={pose.label}
                        type="button"
                        onClick={() => {
                          setLabMode('fk');
                          handleApplyPose(pose.q);
                        }}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors"
                      >
                        {pose.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {analysisTab === 'dof' && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Degrees of Freedom — Spatial Gruebler–Kutzbach Equation
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">{dofInfo.jointChain}</p>
                </div>
                <span className="inline-flex items-center rounded-lg bg-sky-50 border border-sky-200 px-3 py-1.5 font-mono text-xs font-bold text-sky-900 whitespace-nowrap shrink-0">
                  M = {dofInfo.dof} DOF ({dofInfo.configuration})
                </span>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 overflow-x-auto">
                <KatexMath latex={dofInfo.formulaLatex} displayMode />
              </div>

              <div className="grid gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="font-semibold text-slate-900">Rigid Links (N = {dofInfo.linksN})</div>
                  <p className="mt-1 text-slate-600">
                    1 fixed grounded base + 3 moving serial links connected end-to-end.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="font-semibold text-slate-900">1-DOF Joints (J = {dofInfo.jointsJ})</div>
                  <p className="mt-1 text-slate-600">
                    Each revolute (R) or prismatic (P) joint permits fᵢ = 1 independent coordinate.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="font-semibold text-slate-900">Wrist Positioning</div>
                  <p className="mt-1 text-slate-600">
                    {dofInfo.summary}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
