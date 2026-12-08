import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  GitCompare,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { getKinematics } from '../kinematics/index.js';
import { clamp } from '../kinematics/math.js';
import { getRobotConfig, ROBOT_LIST } from '../robots/index.js';
import { useAppStore } from '../store/useAppStore.js';
import { JOINT_COLORS } from '../constants/jointColors.js';
import RoboScene from '../components/three/RoboScene.jsx';
import WorkEnvelope from '../features/envelope/WorkEnvelope.jsx';
import DraggableTarget3D from '../features/kinematics-lab/DraggableTarget3D.jsx';
import TrajectoryPath3D from '../features/pendant/TrajectoryPath3D.jsx';
import JointTrajectoryCharts from '../features/graphs/JointTrajectoryCharts.jsx';
import {
  getDefaultWaypoints,
  planTrajectory,
  sampleTrajectoryAtTime,
  solveNearestIK,
} from '../features/pendant/trajectoryPlanner.js';
import { downloadBlob } from '../features/recorder/VideoRecorder.js';

const PENDANT_STORAGE_KEY = 'robolab_pendant_waypoints_v1';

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

const MOTION_TYPES = [
  { id: 'ptp', label: 'PTP (Joint)' },
  { id: 'lin', label: 'LIN (Linear)' },
  { id: 'circ', label: 'CIRC (Arc)' },
];

const VELOCITY_PROFILES = [
  { id: 'trapezoidal', label: 'Trapezoidal' },
  { id: 'cubic', label: 'Cubic' },
  { id: 'quintic', label: 'Quintic' },
];

function loadAllSavedPrograms() {
  try {
    const raw = localStorage.getItem(PENDANT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveRobotProgram(robotId, waypoints) {
  try {
    const all = loadAllSavedPrograms();
    all[robotId] = waypoints;
    localStorage.setItem(PENDANT_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota failures
  }
}

export default function TeachPendantPage() {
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

  const manualQ = jointsByRobot[robotId];

  const [viewPreset, setViewPreset] = useState('3d');
  const [envelopeMode, setEnvelopeMode] = useState('off');
  const [hudJogOpen, setHudJogOpen] = useState(false);

  // Full screen state
  const stageContainerRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Jog state
  const [jogMode, setJogMode] = useState('joint'); // 'joint' | 'cartesian' | 'manual'
  const [jointStepScale, setJointStepScale] = useState(1); // 1x or 5x
  const [cartStepM, setCartStepM] = useState(0.05);
  const [jogWarning, setJogWarning] = useState(null);
  const jogIntervalRef = useRef(null);
  const isDraggingGripperRef = useRef(false);
  const [manualTarget, setManualTarget] = useState(() => ({ ...kin.fk(manualQ).position }));

  // Program state
  const [waypoints, setWaypoints] = useState(() => {
    const saved = loadAllSavedPrograms();
    return Array.isArray(saved[robotId]) && saved[robotId].length > 0
      ? saved[robotId]
      : getDefaultWaypoints(robotId);
  });
  const [newWpName, setNewWpName] = useState('');
  const [activeWaypointIdx, setActiveWaypointIdx] = useState(null);
  const [importError, setImportError] = useState(null);
  const fileInputRef = useRef(null);

  // Trajectory settings & playback
  const [motionType, setMotionType] = useState('ptp');
  const [compareOther, setCompareOther] = useState(false);
  const [profile, setProfile] = useState('quintic');
  const [segmentDuration, setSegmentDuration] = useState(2.0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopPlayback, setLoopPlayback] = useState(true);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [playbackActive, setPlaybackActive] = useState(false);

  // Reload saved program on robot switch
  useEffect(() => {
    setIsPlaying(false);
    setPlaybackActive(false);
    setPlaybackTime(0);
    setJogWarning(null);
    setImportError(null);
    setActiveWaypointIdx(null);

    const saved = loadAllSavedPrograms();
    if (Array.isArray(saved[robotId]) && saved[robotId].length > 0) {
      setWaypoints(saved[robotId]);
    } else {
      setWaypoints(getDefaultWaypoints(robotId));
    }
  }, [robotId]);

  // Persist waypoints on edit
  useEffect(() => {
    saveRobotProgram(robotId, waypoints);
  }, [robotId, waypoints]);

  // Clean up any active hold-to-jog timer on unmount
  useEffect(() => {
    return () => {
      if (jogIntervalRef.current) clearInterval(jogIntervalRef.current);
    };
  }, []);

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
      setHudJogOpen(true);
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

  const plan = useMemo(
    () =>
      planTrajectory({
        robotId,
        waypoints,
        motionType,
        profile,
        segmentDuration,
      }),
    [robotId, waypoints, motionType, profile, segmentDuration]
  );

  // Optional comparison ghost path (PTP vs LIN)
  const comparePlan = useMemo(() => {
    if (!compareOther) return null;
    const altMotion = motionType === 'ptp' ? 'lin' : 'ptp';
    return planTrajectory({
      robotId,
      waypoints,
      motionType: altMotion,
      profile,
      segmentDuration,
      samplesPerSegment: 28,
    });
  }, [compareOther, motionType, robotId, waypoints, profile, segmentDuration]);

  const sampledFrame = useMemo(() => {
    if (!playbackActive || plan.totalDuration <= 0) return null;
    return sampleTrajectoryAtTime(plan, playbackTime);
  }, [playbackActive, plan, playbackTime]);

  const activeQ = sampledFrame ? sampledFrame.q : manualQ;
  const fkOut = useMemo(() => kin.fk(activeQ), [kin, activeQ]);

  // Keep manual drag gizmo aligned with gripper position whenever not actively dragging
  useEffect(() => {
    if (!isDraggingGripperRef.current) {
      setManualTarget({
        x: Number(fkOut.position.x.toFixed(3)),
        y: Number(fkOut.position.y.toFixed(3)),
        z: Number(fkOut.position.z.toFixed(3)),
      });
    }
  }, [fkOut.position.x, fkOut.position.y, fkOut.position.z]);

  // Playback RAF loop
  useEffect(() => {
    if (!isPlaying || plan.totalDuration <= 0) return undefined;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now) => {
      const dt = Math.min((now - lastTs) / 1000, 0.08);
      lastTs = now;

      setPlaybackTime((prev) => {
        const next = prev + dt;
        if (next >= plan.totalDuration) {
          if (loopPlayback) {
            return next % plan.totalDuration;
          }
          setIsPlaying(false);
          return plan.totalDuration;
        }
        return next;
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, loopPlayback, plan.totalDuration]);

  // Jog helpers (single step + press-and-hold)
  const stopHoldJog = useCallback(() => {
    if (jogIntervalRef.current) {
      clearInterval(jogIntervalRef.current);
      jogIntervalRef.current = null;
    }
  }, []);

  const stepJoint = useCallback(
    (jointIdx, dir) => {
      setIsPlaying(false);
      setPlaybackActive(false);
      setJogWarning(null);
      const current = useAppStore.getState().jointsByRobot[robotId];
      const joint = robotConfig.joints[jointIdx];
      const baseStep = joint.type === 'R' ? 2 : 0.02;
      const delta = dir * baseStep * jointStepScale;
      const nextVal = Number(clamp(current[jointIdx] + delta, joint.min, joint.max).toFixed(3));
      setJointValue(robotId, jointIdx, nextVal);
    },
    [robotId, robotConfig.joints, jointStepScale, setJointValue]
  );

  const stepCartesian = useCallback(
    (axis, dir) => {
      setIsPlaying(false);
      setPlaybackActive(false);
      const current = useAppStore.getState().jointsByRobot[robotId];
      const curPos = kin.fk(current).position;
      const nextTarget = {
        ...curPos,
        [axis]: curPos[axis] + dir * cartStepM,
      };
      const solved = solveNearestIK(kin, nextTarget, current);
      if (solved.reachable) {
        setJogWarning(null);
        setAllJoints(robotId, solved.q);
      } else {
        setJogWarning(
          solved.reasons[0] ||
            `Target (${nextTarget.x.toFixed(2)}, ${nextTarget.y.toFixed(2)}, ${nextTarget.z.toFixed(2)}) m is outside workspace.`
        );
      }
    },
    [robotId, kin, cartStepM, setAllJoints]
  );

  const handleManualGripperDrag = useCallback(
    (nextTarget) => {
      setIsPlaying(false);
      setPlaybackActive(false);
      setManualTarget(nextTarget);
      const current = useAppStore.getState().jointsByRobot[robotId];
      const solved = solveNearestIK(kin, nextTarget, current);
      if (solved.reachable) {
        setJogWarning(null);
        setAllJoints(robotId, solved.q);
      } else {
        setJogWarning(
          solved.reasons[0] ||
            `Target (${nextTarget.x.toFixed(2)}, ${nextTarget.y.toFixed(2)}, ${nextTarget.z.toFixed(2)}) m is outside workspace.`
        );
      }
    },
    [robotId, kin, setAllJoints]
  );

  const handleManualDragEnd = useCallback(() => {
    isDraggingGripperRef.current = false;
    const pos = kin.fk(useAppStore.getState().jointsByRobot[robotId]).position;
    setManualTarget({
      x: Number(pos.x.toFixed(3)),
      y: Number(pos.y.toFixed(3)),
      z: Number(pos.z.toFixed(3)),
    });
  }, [kin, robotId]);

  const startHoldJog = (fn) => {
    stopHoldJog();
    fn();
    jogIntervalRef.current = setInterval(fn, 90);
  };

  // Waypoint actions
  const handleRecordWaypoint = () => {
    setIsPlaying(false);
    setPlaybackActive(false);
    const label = newWpName.trim() || `Point ${waypoints.length + 1}`;
    const qCopy = activeQ.map((v) => Number(v.toFixed(4)));
    const wp = {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: label,
      q: qCopy,
      position: kin.fk(qCopy).position,
    };
    setWaypoints((prev) => [...prev, wp]);
    setNewWpName('');
    setActiveWaypointIdx(waypoints.length);
  };

  const handleUpdateWaypoint = (idx) => {
    const qCopy = activeQ.map((v) => Number(v.toFixed(4)));
    setWaypoints((prev) =>
      prev.map((wp, i) =>
        i === idx ? { ...wp, q: qCopy, position: kin.fk(qCopy).position } : wp
      )
    );
  };

  const handleMoveWaypoint = (idx, dir) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= waypoints.length) return;
    setWaypoints((prev) => {
      const next = [...prev];
      const tmp = next[idx];
      next[idx] = next[targetIdx];
      next[targetIdx] = tmp;
      return next;
    });
    setActiveWaypointIdx(targetIdx);
  };

  const handleDeleteWaypoint = (idx) => {
    setIsPlaying(false);
    setPlaybackActive(false);
    setWaypoints((prev) => prev.filter((_, i) => i !== idx));
    setActiveWaypointIdx(null);
  };

  const handleJumpToWaypoint = (idx) => {
    const wp = waypoints[idx];
    if (!wp) return;
    setIsPlaying(false);
    setPlaybackActive(false);
    setActiveWaypointIdx(idx);
    setAllJoints(robotId, wp.q);
    setJogWarning(null);
  };

  const handleExportJson = () => {
    const payload = {
      app: 'RoboLab',
      version: 1,
      robotId,
      motionType,
      profile,
      segmentDuration,
      waypoints: waypoints.map((wp) => ({
        name: wp.name,
        q: wp.q,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    downloadBlob(blob, `robolab-${robotId}-program.json`);
  };

  const handleImportJson = async (e) => {
    setImportError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.waypoints)) {
        setImportError('Invalid JSON format: missing "waypoints" array.');
        return;
      }
      if (parsed.robotId && parsed.robotId !== robotId) {
        setImportError(
          `This program was saved for "${parsed.robotId}", but the active robot is "${robotId}".`
        );
        return;
      }

      const importedWps = [];
      for (let i = 0; i < parsed.waypoints.length; i++) {
        const item = parsed.waypoints[i];
        if (!Array.isArray(item.q) || item.q.length !== 3) {
          setImportError(`Waypoint #${i + 1} is missing a 3-element joint vector q.`);
          return;
        }
        const check = kin.checkLimits(item.q);
        if (!check.valid) {
          setImportError(
            `Waypoint #${i + 1} (${item.name || 'unnamed'}): ${check.violations[0].reason}`
          );
          return;
        }
        importedWps.push({
          id: `wp-imp-${Date.now()}-${i}`,
          name: String(item.name || `Point ${i + 1}`),
          q: check.clamped,
          position: kin.fk(check.clamped).position,
        });
      }

      if (importedWps.length === 0) {
        setImportError('Imported JSON contains zero waypoints.');
        return;
      }

      setIsPlaying(false);
      setPlaybackActive(false);
      setPlaybackTime(0);
      if (parsed.motionType && ['ptp', 'lin', 'circ'].includes(parsed.motionType)) {
        setMotionType(parsed.motionType);
      }
      if (parsed.profile && ['trapezoidal', 'cubic', 'quintic'].includes(parsed.profile)) {
        setProfile(parsed.profile);
      }
      if (typeof parsed.segmentDuration === 'number') {
        setSegmentDuration(clamp(parsed.segmentDuration, 0.4, 4.0));
      }
      setWaypoints(importedWps);
      setAllJoints(robotId, importedWps[0].q);
    } catch {
      setImportError('Could not parse JSON file. Check file syntax and try again.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-5 space-y-5">
      {/* Header & Robot Switcher */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Teach Pendant &amp; Trajectory Graphs · {robotConfig.name} ({robotConfig.configuration})
          </h1>
          <p className="text-sm text-slate-600">
            Jog in Joint or Cartesian space, teach waypoints, compare PTP / LIN / CIRC paths, and inspect velocity/acceleration graphs.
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
                to={`/pendant/${r.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(`/pendant/${r.id}`);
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

      {/* Main Two-Column Teach Pendant Workspace */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: 3D Trajectory Viewport + Playback & Safety Bar */}
        <section className="lg:col-span-7 space-y-3">
          <div
            ref={stageContainerRef}
            className={
              isFullscreen
                ? 'fixed inset-0 z-50 bg-slate-100'
                : 'relative h-[420px] sm:h-[490px] lg:h-[540px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100'
            }
          >
            <RoboScene robotId={robotId} q={activeQ} viewPreset={viewPreset}>
              <RobotModel q={activeQ} />
              <DraggableTarget3D
                target={manualTarget}
                reachable={!jogWarning}
                visible={jogMode === 'manual' && !isPlaying}
                labelPrefix="Gripper"
                onDragStart={() => {
                  isDraggingGripperRef.current = true;
                  setIsPlaying(false);
                  setPlaybackActive(false);
                }}
                onDragEnd={handleManualDragEnd}
                onChangeTarget={handleManualGripperDrag}
              />
              <TrajectoryPath3D
                waypoints={waypoints}
                plan={plan}
                comparePlan={comparePlan}
                motionType={motionType}
                activeWaypointIdx={activeWaypointIdx}
              />
              <WorkEnvelope robotId={robotId} q={activeQ} mode={envelopeMode} />
            </RoboScene>

            {/* Top HUD: Camera Views, Robot Switcher (Fullscreen), Envelope Sweep & Full Screen */}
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
                    <div
                      role="group"
                      aria-label="Switch robot configuration"
                      className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
                    >
                      {ROBOT_LIST.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => navigate(`/pendant/${r.id}`)}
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
                  )}
                </div>

                {/* Work Envelope Sweep buttons */}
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

              <div className="flex items-center gap-2 pointer-events-auto">
                <div className="hidden sm:flex rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-sky-600" />
                    PTP
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-600" />
                    LIN
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-amber-600" />
                    CIRC
                  </span>
                </div>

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

            {/* Bottom HUD: Left Collapsible Jog & Waypoint Controller + Right Trajectory Playback Dock */}
            <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 pointer-events-none">
              {/* Bottom-Left: Collapsible Teach Pendant Jogger */}
              <div className="pointer-events-auto w-full sm:w-80 rounded-xl border border-slate-200 bg-white shadow-md">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => setHudJogOpen((o) => !o)}
                    className="flex items-center gap-1.5 text-left text-xs font-semibold text-slate-900"
                  >
                    {hudJogOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                    ) : (
                      <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                    )}
                    <span>Jog &amp; Teach</span>
                    <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
                      ({fkOut.position.x.toFixed(2)}, {fkOut.position.y.toFixed(2)},{' '}
                      {fkOut.position.z.toFixed(2)}) m
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRecordWaypoint}
                    className="inline-flex items-center gap-1 rounded bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Record</span>
                  </button>
                </div>

                {!hudJogOpen && (
                  <div className="border-t border-slate-100 px-3 py-1.5 flex flex-wrap gap-2 font-mono text-[11px] text-slate-700 tabular-nums">
                    {robotConfig.joints.map((j, idx) => (
                      <span key={j.key} className="inline-flex items-center gap-1">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: JOINT_COLORS[idx].hex }}
                        />
                        {j.symbol}={activeQ[idx].toFixed(j.type === 'R' ? 1 : 3)}
                        {j.unit}
                      </span>
                    ))}
                  </div>
                )}

                {hudJogOpen && (
                  <div className="border-t border-slate-100 px-3 py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex rounded-md bg-slate-100 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setJogMode('joint');
                            setJogWarning(null);
                          }}
                          className={`rounded px-2 py-0.5 font-semibold ${
                            jogMode === 'joint'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          Joints
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setJogMode('cartesian');
                            setJogWarning(null);
                          }}
                          className={`rounded px-2 py-0.5 font-semibold ${
                            jogMode === 'cartesian'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          XYZ (IK)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsPlaying(false);
                            setPlaybackActive(false);
                            setJogMode('manual');
                            setJogWarning(null);
                          }}
                          className={`rounded px-2 py-0.5 font-semibold ${
                            jogMode === 'manual'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          Manual
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setPlaybackActive(false);
                          resetRobotHome(robotId);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:text-sky-900"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Home</span>
                      </button>
                    </div>

                    {jogMode === 'joint' ? (
                      <div className="space-y-1.5">
                        {robotConfig.joints.map((joint, idx) => {
                          const color = JOINT_COLORS[idx];
                          return (
                            <div
                              key={joint.key}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="rounded px-1 py-0.2 text-[10px] font-bold text-white"
                                  style={{ backgroundColor: color.hex }}
                                >
                                  {color.tag}
                                </span>
                                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                  {activeQ[idx].toFixed(joint.type === 'R' ? 1 : 3)} {joint.unit}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Jog ${joint.label} negative`}
                                  onPointerDown={() => startHoldJog(() => stepJoint(idx, -1))}
                                  onPointerUp={stopHoldJog}
                                  onPointerLeave={stopHoldJog}
                                  onPointerCancel={stopHoldJog}
                                  className="h-7 w-9 rounded border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900 hover:bg-slate-100 select-none"
                                >
                                  −
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Jog ${joint.label} positive`}
                                  onPointerDown={() => startHoldJog(() => stepJoint(idx, 1))}
                                  onPointerUp={stopHoldJog}
                                  onPointerLeave={stopHoldJog}
                                  onPointerCancel={stopHoldJog}
                                  className="h-7 w-9 rounded border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900 hover:bg-slate-100 select-none"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : jogMode === 'cartesian' ? (
                      <div className="space-y-1.5">
                        {['x', 'y', 'z'].map((axis) => (
                          <div
                            key={axis}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="font-mono font-semibold text-slate-900 uppercase tabular-nums">
                              {axis}: {fkOut.position[axis].toFixed(3)} m
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onPointerDown={() => startHoldJog(() => stepCartesian(axis, -1))}
                                onPointerUp={stopHoldJog}
                                onPointerLeave={stopHoldJog}
                                onPointerCancel={stopHoldJog}
                                className="h-7 w-10 rounded border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900 hover:bg-slate-100 select-none"
                              >
                                −{axis.toUpperCase()}
                              </button>
                              <button
                                type="button"
                                onPointerDown={() => startHoldJog(() => stepCartesian(axis, 1))}
                                onPointerUp={stopHoldJog}
                                onPointerLeave={stopHoldJog}
                                onPointerCancel={stopHoldJog}
                                className="h-7 w-10 rounded border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900 hover:bg-slate-100 select-none"
                              >
                                +{axis.toUpperCase()}
                              </button>
                            </div>
                          </div>
                        ))}
                        {jogWarning && (
                          <div className="rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-900">
                            {jogWarning}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2 text-[11px]">
                        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-emerald-950 leading-snug">
                          Drag the <strong>Gripper</strong> 3D gizmo in the viewport, then click{' '}
                          <strong>Record</strong> to add waypoints to the path.
                        </p>
                        <div className="flex items-center justify-between font-mono text-slate-700 tabular-nums">
                          <span>
                            TCP: ({fkOut.position.x.toFixed(2)}, {fkOut.position.y.toFixed(2)},{' '}
                            {fkOut.position.z.toFixed(2)}) m
                          </span>
                        </div>
                        {jogWarning && (
                          <div className="rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-900">
                            {jogWarning}
                          </div>
                        )}
                      </div>
                    )}

                    {waypoints.length > 0 && (
                      <div className="pt-1 border-t border-slate-100 flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-semibold text-slate-500 mr-0.5">
                          Jump:
                        </span>
                        {waypoints.map((wp, idx) => (
                          <button
                            key={wp.id}
                            type="button"
                            onClick={() => handleJumpToWaypoint(idx)}
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold border ${
                              activeWaypointIdx === idx
                                ? 'border-sky-700 bg-sky-700 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            W{idx + 1}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom-Right (Full Screen): Trajectory Playback, Motion/Profile Switchers & Safety Dock */}
              {isFullscreen && (
                <div className="pointer-events-auto w-full sm:w-auto sm:max-w-lg rounded-xl border border-slate-200 bg-white p-3 shadow-lg space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={plan.totalDuration <= 0}
                        onClick={() => {
                          setPlaybackActive(true);
                          setActiveWaypointIdx(null);
                          setIsPlaying((p) => !p);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        <span>{isPlaying ? 'Pause' : 'Play Program'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setPlaybackActive(false);
                          setPlaybackTime(0);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <Square className="h-3.5 w-3.5" />
                        <span>Stop</span>
                      </button>

                      <label className="ml-1 inline-flex items-center gap-1 text-xs font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={loopPlayback}
                          onChange={(e) => setLoopPlayback(e.target.checked)}
                          className="accent-sky-700"
                        />
                        <span>Loop</span>
                      </label>
                    </div>

                    <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                      {playbackTime.toFixed(2)}s / {plan.totalDuration.toFixed(2)}s
                    </span>
                  </div>

                  <input
                    type="range"
                    aria-label="Full screen trajectory scrub"
                    min={0}
                    max={Math.max(0.1, plan.totalDuration)}
                    step={0.02}
                    value={playbackTime}
                    disabled={plan.totalDuration <= 0}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setPlaybackActive(true);
                      setPlaybackTime(Number(e.target.value));
                    }}
                    className="w-full h-1.5 accent-sky-700 cursor-pointer disabled:opacity-40"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <div className="inline-flex rounded-md bg-slate-100 p-0.5 text-[11px]">
                      {MOTION_TYPES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setMotionType(m.id)}
                          className={`rounded px-2 py-0.5 font-semibold ${
                            motionType === m.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          {m.id.toUpperCase()}
                        </button>
                      ))}
                    </div>

                    <div className="inline-flex rounded-md bg-slate-100 p-0.5 text-[11px]">
                      {VELOCITY_PROFILES.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setProfile(p.id)}
                          className={`rounded px-2 py-0.5 font-semibold ${
                            profile === p.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setCompareOther((c) => !c)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        compareOther
                          ? 'border-sky-700 bg-sky-50 text-sky-900'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <GitCompare className="h-3 w-3" />
                      <span>Compare</span>
                    </button>
                  </div>

                  {plan.flags.length === 0 ? (
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                      <span>All joint limits, speeds, and clearances satisfied</span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 rounded bg-red-50 px-2 py-1 text-[11px] text-red-900">
                      <span className="truncate font-medium">
                        {plan.flags.length} safety warning(s): {plan.flags[0].message}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setPlaybackActive(true);
                          setPlaybackTime(plan.flags[0].time);
                        }}
                        className="font-mono font-semibold underline shrink-0"
                      >
                        Inspect
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Trajectory Playback Controls */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={plan.totalDuration <= 0}
                  onClick={() => {
                    setPlaybackActive(true);
                    setActiveWaypointIdx(null);
                    setIsPlaying((p) => !p);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{isPlaying ? 'Pause' : 'Play Program'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setPlaybackActive(false);
                    setPlaybackTime(0);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop</span>
                </button>

                <label className="ml-1 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={loopPlayback}
                    onChange={(e) => setLoopPlayback(e.target.checked)}
                    className="accent-sky-700"
                  />
                  <span>Loop</span>
                </label>
              </div>

              <span className="font-mono text-xs text-slate-600 tabular-nums">
                t = {playbackTime.toFixed(2)}s / {plan.totalDuration.toFixed(2)}s
              </span>
            </div>

            <input
              type="range"
              aria-label="Trajectory timeline scrub"
              min={0}
              max={Math.max(0.1, plan.totalDuration)}
              step={0.02}
              value={playbackTime}
              disabled={plan.totalDuration <= 0}
              onChange={(e) => {
                setIsPlaying(false);
                setPlaybackActive(true);
                setPlaybackTime(Number(e.target.value));
              }}
              className="w-full accent-sky-700 cursor-pointer disabled:opacity-40"
            />

            {/* Safety & Collision Checks Banner */}
            {plan.flags.length === 0 ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 flex items-center gap-2 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Safety Check Passed: all joint limits, speed limits, and floor/pedestal clearances are satisfied.
                </span>
              </div>
            ) : (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-1.5 text-xs text-red-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                  <span>Safety Warnings Detected ({plan.flags.length}):</span>
                </div>
                <ul className="space-y-1 pl-5 list-disc">
                  {plan.flags.map((f, idx) => (
                    <li key={idx} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="uppercase text-[10px] mr-1">[{f.type}]</strong>
                        {f.message}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setPlaybackActive(true);
                          setPlaybackTime(f.time);
                        }}
                        className="font-mono text-[11px] font-semibold text-red-800 underline hover:text-red-950"
                      >
                        Inspect t={f.time.toFixed(2)}s
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {plan.notes.length > 0 && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                {plan.notes[0]}
              </p>
            )}
          </div>
        </section>

        {/* Right: Teach Pendant Jog Controls, Motion Planner Settings & Waypoint Program */}
        <aside className="lg:col-span-5 space-y-4">
          {/* 1. Jog Pendant Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">Jog Control</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setJogMode('joint');
                    setJogWarning(null);
                  }}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    jogMode === 'joint'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Joint Space
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setJogMode('cartesian');
                    setJogWarning(null);
                  }}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    jogMode === 'cartesian'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Cartesian (XYZ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setPlaybackActive(false);
                    setJogMode('manual');
                    setJogWarning(null);
                  }}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    jogMode === 'manual'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Manual
                </button>
              </div>
            </div>

            {jogMode === 'joint' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Hold or tap ± to jog joints</span>
                  <div className="inline-flex items-center gap-1">
                    <span>Step:</span>
                    {[1, 5].map((scale) => (
                      <button
                        key={scale}
                        type="button"
                        onClick={() => setJointStepScale(scale)}
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold border ${
                          jointStepScale === scale
                            ? 'border-sky-600 bg-sky-50 text-sky-900'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        {scale}x
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setPlaybackActive(false);
                        resetRobotHome(robotId);
                      }}
                      className="ml-1 inline-flex items-center gap-1 text-sky-700 font-medium hover:text-sky-900"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Home
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {robotConfig.joints.map((joint, idx) => {
                    const color = JOINT_COLORS[idx];
                    return (
                      <div
                        key={joint.key}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white shrink-0"
                            style={{ backgroundColor: color.hex }}
                          >
                            {color.tag}
                          </span>
                          <div className="truncate">
                            <div className="text-xs font-semibold text-slate-900">
                              {joint.label}
                            </div>
                            <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                              {activeQ[idx].toFixed(joint.type === 'R' ? 1 : 3)} {joint.unit}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-label={`Jog ${joint.label} negative`}
                            onPointerDown={() => startHoldJog(() => stepJoint(idx, -1))}
                            onPointerUp={stopHoldJog}
                            onPointerLeave={stopHoldJog}
                            onPointerCancel={stopHoldJog}
                            className="h-8 w-10 rounded-md border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 hover:bg-slate-100 active:bg-slate-200 select-none"
                          >
                            −
                          </button>
                          <button
                            type="button"
                            aria-label={`Jog ${joint.label} positive`}
                            onPointerDown={() => startHoldJog(() => stepJoint(idx, 1))}
                            onPointerUp={stopHoldJog}
                            onPointerLeave={stopHoldJog}
                            onPointerCancel={stopHoldJog}
                            className="h-8 w-10 rounded-md border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 hover:bg-slate-100 active:bg-slate-200 select-none"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : jogMode === 'cartesian' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>World Z-Up Cartesian Jog (via IK)</span>
                  <div className="inline-flex items-center gap-1">
                    {[0.02, 0.05, 0.1].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setCartStepM(st)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold border ${
                          cartStepM === st
                            ? 'border-sky-600 bg-sky-50 text-sky-900'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        {st}m
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  {['x', 'y', 'z'].map((axis) => (
                    <div
                      key={axis}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                    >
                      <div className="text-xs font-semibold text-slate-900 uppercase">
                        World {axis}:{' '}
                        <span className="font-mono text-slate-700 tabular-nums">
                          {fkOut.position[axis].toFixed(3)} m
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onPointerDown={() => startHoldJog(() => stepCartesian(axis, -1))}
                          onPointerUp={stopHoldJog}
                          onPointerLeave={stopHoldJog}
                          onPointerCancel={stopHoldJog}
                          className="h-8 w-11 rounded-md border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900 hover:bg-slate-100 active:bg-slate-200 select-none"
                        >
                          −{axis.toUpperCase()}
                        </button>
                        <button
                          type="button"
                          onPointerDown={() => startHoldJog(() => stepCartesian(axis, 1))}
                          onPointerUp={stopHoldJog}
                          onPointerLeave={stopHoldJog}
                          onPointerCancel={stopHoldJog}
                          className="h-8 w-11 rounded-md border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900 hover:bg-slate-100 active:bg-slate-200 select-none"
                        >
                          +{axis.toUpperCase()}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {jogWarning && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950">
                    {jogWarning}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Lead-Through Teaching (Drag Gripper in 3D)</span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setPlaybackActive(false);
                      resetRobotHome(robotId);
                    }}
                    className="inline-flex items-center gap-1 text-sky-700 font-medium hover:text-sky-900"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Home
                  </button>
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 space-y-2">
                  <p>
                    Drag the 3-axis <strong>Gripper</strong> gizmo directly in the 3D viewport to
                    position the end-effector, then click <strong>Record</strong> to add waypoints
                    to the path.
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-emerald-200/70 font-mono text-[11px] tabular-nums">
                    <span>
                      TCP: ({fkOut.position.x.toFixed(3)}, {fkOut.position.y.toFixed(3)},{' '}
                      {fkOut.position.z.toFixed(3)}) m
                    </span>
                    <button
                      type="button"
                      onClick={handleRecordWaypoint}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 font-sans text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Record Waypoint
                    </button>
                  </div>
                </div>

                {jogWarning && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950">
                    {jogWarning}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Motion Type & Velocity Profile Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-sm font-semibold text-slate-900">
              Motion Type &amp; Velocity Profile
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-600">Path Interpolation</div>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                {MOTION_TYPES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMotionType(m.id)}
                    className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                      motionType === m.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-1.5 pt-1 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compareOther}
                  onChange={(e) => setCompareOther(e.target.checked)}
                  className="accent-sky-700"
                />
                <GitCompare className="h-3.5 w-3.5 text-slate-500" />
                <span>
                  Overlay {motionType === 'ptp' ? 'LIN straight path' : 'PTP curved path'} for comparison
                </span>
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-600">Velocity Profile</div>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                {VELOCITY_PROFILES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProfile(p.id)}
                    className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                      profile === p.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1 pt-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="segment-duration" className="font-medium text-slate-700">
                  Move Duration (per segment)
                </label>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {segmentDuration.toFixed(1)} s
                </span>
              </div>
              <input
                id="segment-duration"
                type="range"
                min={0.4}
                max={4.0}
                step={0.2}
                value={segmentDuration}
                onChange={(e) => setSegmentDuration(Number(e.target.value))}
                className="w-full accent-sky-700 cursor-pointer"
              />
            </div>
          </div>

          {/* 3. Waypoint Program List + JSON Export/Import */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">
                Waypoints ({waypoints.length})
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setPlaybackActive(false);
                    setActiveWaypointIdx(null);
                    setWaypoints([]);
                  }}
                  className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setPlaybackActive(false);
                    setWaypoints(getDefaultWaypoints(robotId));
                  }}
                  className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  Load Demo
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3 w-3" />
                  Export
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-3 w-3" />
                  Import
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportJson}
                  className="hidden"
                />
              </div>
            </div>

            {importError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] text-red-900">
                {importError}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={newWpName}
                onChange={(e) => setNewWpName(e.target.value)}
                placeholder={`Waypoint name (e.g. Point ${waypoints.length + 1})`}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleRecordWaypoint}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Record
              </button>
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {waypoints.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  No waypoints yet. Jog the robot and click Record.
                </div>
              ) : (
                waypoints.map((wp, idx) => (
                  <div
                    key={wp.id}
                    className={`p-2.5 flex items-center justify-between gap-2 text-xs ${
                      activeWaypointIdx === idx ? 'bg-sky-50' : 'bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToWaypoint(idx)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="font-semibold text-slate-900 truncate">
                        W{idx + 1} · {wp.name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 truncate tabular-nums">
                        ({wp.position.x.toFixed(2)}, {wp.position.y.toFixed(2)},{' '}
                        {wp.position.z.toFixed(2)}) m
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title="Overwrite with current pose"
                        onClick={() => handleUpdateWaypoint(idx)}
                        className="rounded px-1.5 py-1 text-[10px] font-semibold text-sky-700 hover:bg-sky-100"
                      >
                        Set
                      </button>
                      <button
                        type="button"
                        aria-label="Move waypoint up"
                        disabled={idx === 0}
                        onClick={() => handleMoveWaypoint(idx, -1)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Move waypoint down"
                        disabled={idx === waypoints.length - 1}
                        onClick={() => handleMoveWaypoint(idx, 1)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete waypoint"
                        onClick={() => handleDeleteWaypoint(idx)}
                        className="rounded p-1 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Bottom: Live Recharts Position, Velocity & Acceleration Graphs */}
      <section aria-label="Joint trajectory graphs" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Live Joint Position, Velocity &amp; Acceleration Profiles
          </h2>
          <span className="text-xs text-slate-500">
            Click anywhere on a graph to jump the 3D robot to that instant
          </span>
        </div>

        <JointTrajectoryCharts
          joints={robotConfig.joints}
          plan={plan}
          currentTime={playbackTime}
          onScrubTime={(t) => {
            setIsPlaying(false);
            setPlaybackActive(true);
            setPlaybackTime(t);
          }}
        />
      </section>
    </div>
  );
}
