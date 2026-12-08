import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Video,
} from 'lucide-react';
import { getKinematics } from '../kinematics/index.js';
import { getRobotConfig, ROBOT_LIST } from '../robots/index.js';
import { JOINT_COLORS } from '../constants/jointColors.js';
import { useAppStore } from '../store/useAppStore.js';
import RoboScene from '../components/three/RoboScene.jsx';
import WorkEnvelope from '../features/envelope/WorkEnvelope.jsx';
import JointSliders from '../components/JointSliders.jsx';
import PartInspector from '../components/PartInspector.jsx';
import { buildRobotTimeline, evaluateTimeline } from '../features/task/taskSequence.js';
import {
  JointMotionIndicator3D,
  PartLabels3D,
  SelectedPartLabel3D,
} from '../features/tour/JointIndicators3D.jsx';
import TaskSceneProps from '../features/task/TaskSceneProps.jsx';
import {
  downloadBlob,
  drawCompositeRecordingFrame,
  getVideoSupportInfo,
} from '../features/recorder/VideoRecorder.js';

const ENVELOPE_MODES = [
  { id: 'off', label: 'Off', shortLabel: 'Off' },
  { id: 'curve', label: '1. Curve (J1)', shortLabel: '1. Curve' },
  { id: 'surface', label: '2. Surface (J1+J2)', shortLabel: '2. Surface' },
  { id: 'volume', label: '3. Volume', shortLabel: '3. Volume' },
];

const VIEW_PRESETS = [
  { id: '3d', label: '3D' },
  { id: 'top', label: 'Top' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
];

const SPEEDS = [0.25, 0.5, 1, 1.5, 2];

export default function LearnPage() {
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
  const [envelopeMode, setEnvelopeMode] = useState('volume');
  const [sectionCut, setSectionCut] = useState(100);
  const [selectedPartId, setSelectedPartId] = useState(null);
  const [labelSize, setLabelSize] = useState(15);
  const [hudJointOpen, setHudJointOpen] = useState(true);

  // Tour & Task Timeline State
  const timeline = useMemo(() => buildRobotTimeline(robotId), [robotId]);
  const [tourActive, setTourActive] = useState(false);
  const [showEnvelopeInTour, setShowEnvelopeInTour] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [timeSec, setTimeSec] = useState(0);
  const [cycleCount, setCycleCount] = useState(1);
  const [speed, setSpeed] = useState(1);

  // Full Screen State (native Fullscreen API with CSS overlay fallback)
  const stageContainerRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Video Recording State
  const sceneContextRef = useRef(null);
  const recorderRef = useRef(null);
  const compositeCanvasRef = useRef(null);
  const recordingStartTokenRef = useRef(0);
  const [cameraSnapKey, setCameraSnapKey] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordError, setRecordError] = useState(null);
  const videoSupport = useMemo(() => getVideoSupportInfo(), []);

  const evalState = useMemo(
    () => (tourActive ? evaluateTimeline(timeline, timeSec) : null),
    [tourActive, timeline, timeSec]
  );

  const activeQ = evalState ? evalState.q : manualQ;
  const fkOut = kin.fk(activeQ);
  const armOpacity = evalState ? evalState.armOpacity : 1;
  const gripOpen = evalState ? evalState.gripOpen : 0.032;

  const tourCameraPos =
    tourActive && (isPlaying || isRecording) && evalState ? evalState.cameraPos : null;

  // Reset tour/recording when switching robot
  useEffect(() => {
    recordingStartTokenRef.current += 1;
    setTourActive(false);
    setShowEnvelopeInTour(false);
    setIsPlaying(false);
    setTimeSec(0);
    setCycleCount(1);
    setSelectedPartId(null);
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  }, [robotId]);

  // Sync native fullscreen change & Esc key fallback
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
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

  // Animation playback & composite video frame loop
  useEffect(() => {
    if (!tourActive || !isPlaying) return undefined;

    let rafId = 0;
    let lastTs = performance.now();

    const stepFrame = (now) => {
      const dt = Math.min((now - lastTs) / 1000, 0.08);
      lastTs = now;

      setTimeSec((prev) => {
        const effectiveSpeed = isRecording ? 1 : speed;
        const next = prev + dt * effectiveSpeed;

        if (isRecording && compositeCanvasRef.current && sceneContextRef.current) {
          const frameState = evaluateTimeline(timeline, Math.min(next, timeline.totalDuration));
          drawCompositeRecordingFrame({
            compositeCanvas: compositeCanvasRef.current,
            webglCanvas: sceneContextRef.current.webglCanvas,
            camera: sceneContextRef.current.camera,
            robotId,
            evalState: frameState,
            labelSize,
          });
        }

        if (next >= timeline.totalDuration) {
          if (isRecording) {
            setIsPlaying(false);
            if (recorderRef.current && recorderRef.current.state === 'recording') {
              recorderRef.current.stop();
            }
            return timeline.totalDuration;
          }
          // Skip intro on subsequent loops; repeat the Table 1 <-> Table 2 cycle continuously
          setCycleCount((c) => c + 1);
          const cycleDur = Math.max(0.1, timeline.taskCycleDuration);
          const overflow = (next - timeline.taskStartTime) % cycleDur;
          return timeline.taskStartTime + overflow;
        }
        return next;
      });

      rafId = requestAnimationFrame(stepFrame);
    };

    rafId = requestAnimationFrame(stepFrame);
    return () => cancelAnimationFrame(rafId);
  }, [tourActive, isPlaying, speed, timeline, isRecording, robotId, labelSize]);

  const handleRunTask = () => {
    setSelectedPartId(null);
    setViewPreset('3d');
    setTourActive(true);
    setShowEnvelopeInTour(false);
    setCycleCount(1);
    setTimeSec(0);
    setCameraSnapKey((k) => k + 1);
    setIsPlaying(true);
  };

  const handleStopTask = () => {
    recordingStartTokenRef.current += 1;
    if (isRecording && recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
    setIsPlaying(false);
    setTourActive(false);
    setShowEnvelopeInTour(false);
    setCycleCount(1);
    setTimeSec(0);
  };

  const handleSelectEnvelopeMode = (nextMode) => {
    setEnvelopeMode(nextMode);
    if (tourActive) {
      setShowEnvelopeInTour(nextMode !== 'off');
    }
  };

  const handleSkipIntro = () => {
    setViewPreset('3d');
    setTourActive(true);
    setTimeSec(timeline.taskStartTime);
    setCameraSnapKey((k) => k + 1);
    setIsPlaying(true);
  };

  const handleStepSegment = (dir) => {
    setTourActive(true);
    setIsPlaying(false);
    const segs = timeline.segments;
    const idx = segs.findIndex((s) => timeSec >= s.start && timeSec <= s.end);
    const curIdx = idx === -1 ? 0 : idx;
    const targetIdx = Math.max(0, Math.min(segs.length - 1, curIdx + dir));
    setTimeSec(segs[targetIdx].start + 0.01);
  };

  const toggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (stageContainerRef.current?.requestFullscreen) {
          await stageContainerRef.current.requestFullscreen();
        }
      } catch {
        // Iframe environments may block native Fullscreen API; CSS fixed inset-0 fallback remains active.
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

  const handleDownloadVideo = () => {
    setRecordError(null);
    if (!videoSupport.supported) {
      setRecordError(videoSupport.reason);
      return;
    }

    if (isRecording) {
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        recorderRef.current.stop();
      }
      return;
    }

    if (!sceneContextRef.current?.webglCanvas) {
      setRecordError('3D viewport is unavailable (WebGL disabled), so video cannot be recorded.');
      return;
    }

    try {
      const comp = document.createElement('canvas');
      comp.width = 1280;
      comp.height = 720;
      compositeCanvasRef.current = comp;

      const initialState = evaluateTimeline(timeline, 0);
      if (sceneContextRef.current.camera && initialState.cameraPos) {
        sceneContextRef.current.camera.position.set(...initialState.cameraPos);
        sceneContextRef.current.camera.lookAt(0, 0.85, 0);
        sceneContextRef.current.camera.updateMatrixWorld();
      }
      drawCompositeRecordingFrame({
        compositeCanvas: comp,
        webglCanvas: sceneContextRef.current.webglCanvas,
        camera: sceneContextRef.current.camera,
        robotId,
        evalState: initialState,
        labelSize,
      });

      const stream = comp.captureStream(30);
      const options = videoSupport.mimeType
        ? { mimeType: videoSupport.mimeType, videoBitsPerSecond: 4000000 }
        : { videoBitsPerSecond: 4000000 };
      const recorder = new MediaRecorder(stream, options);
      const chunks = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        setIsRecording(false);
        stream.getTracks().forEach((tr) => tr.stop());
        if (chunks.length > 0) {
          const blob = new Blob(chunks, {
            type: videoSupport.mimeType || 'video/webm',
          });
          downloadBlob(blob, `robolab-${robotId}-tour.${videoSupport.extension}`);
        }
      };

      const token = recordingStartTokenRef.current + 1;
      recordingStartTokenRef.current = token;
      recorderRef.current = recorder;

      setIsRecording(true);
      setViewPreset('3d');
      setTourActive(true);
      setShowEnvelopeInTour(false);
      setCycleCount(1);
      setSpeed(1);
      setTimeSec(0);
      setIsPlaying(false);
      setCameraSnapKey((k) => k + 1);

      // Wait two animation frames so WebGL renders the snapped wide framing before frame 0 is captured.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (recordingStartTokenRef.current !== token || !sceneContextRef.current) {
            stream.getTracks().forEach((tr) => tr.stop());
            return;
          }
          drawCompositeRecordingFrame({
            compositeCanvas: comp,
            webglCanvas: sceneContextRef.current.webglCanvas,
            camera: sceneContextRef.current.camera,
            robotId,
            evalState: initialState,
            labelSize,
          });
          recorder.start(250);
          setIsPlaying(true);
        });
      });
    } catch (err) {
      setIsRecording(false);
      setRecordError(
        `Could not start video recording in this browser: ${err?.message || 'Unsupported codec'}`
      );
    }
  };

  const handleRobotSwitch = (nextId) => {
    setSelectedPartId(null);
    navigate(`/learn/${nextId}`);
  };

  const progressPct = Math.round((timeSec / timeline.totalDuration) * 100);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-5 space-y-5">
      {/* Robot Configuration Selector Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            {robotConfig.name} ({robotConfig.configuration})
          </h1>
          <p className="text-sm text-slate-600">{robotConfig.tagline}</p>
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
                to={`/learn/${r.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleRobotSwitch(r.id);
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

      {/* Main Two-Zone Simulation Layout */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left/Top Zone: Interactive 3D Viewport + Tour Timeline */}
        <section className="lg:col-span-8 space-y-3">
          <div
            ref={stageContainerRef}
            className={
              isFullscreen
                ? 'fixed inset-0 z-50 bg-slate-100'
                : 'relative h-[430px] sm:h-[510px] lg:h-[580px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100'
            }
          >
            <RoboScene
              robotId={robotId}
              q={activeQ}
              viewPreset={viewPreset}
              tourCameraPos={tourCameraPos}
              cameraSnapKey={cameraSnapKey}
              onClearSelection={() => setSelectedPartId(null)}
              sceneContextRef={sceneContextRef}
            >
              <RobotModel
                q={activeQ}
                selectedPartId={selectedPartId}
                onSelectPart={setSelectedPartId}
                opacity={armOpacity}
                gripOpen={gripOpen}
              />
              <WorkEnvelope
                robotId={robotId}
                q={activeQ}
                mode={tourActive && !showEnvelopeInTour ? 'off' : envelopeMode}
                sectionCut={sectionCut}
              />
              {selectedPartId && !(tourActive && evalState?.showPartLabels) && (
                <SelectedPartLabel3D
                  robotId={robotId}
                  q={activeQ}
                  selectedPartId={selectedPartId}
                  parts={robotConfig.parts}
                />
              )}
              {tourActive && evalState && (
                <>
                  <PartLabels3D
                    robotId={robotId}
                    q={activeQ}
                    visible={evalState.showPartLabels}
                    labelSize={labelSize}
                  />
                  <JointMotionIndicator3D
                    robotId={robotId}
                    q={activeQ}
                    activeJointIndex={evalState.activeJointIndex}
                  />
                </>
              )}
              <TaskSceneProps
                robotId={robotId}
                partPos={evalState ? evalState.partPos : robotConfig.task.pick}
                holdingPart={evalState ? evalState.holdingPart : false}
                visible={tourActive || envelopeMode === 'off'}
              />
            </RoboScene>

            {/* Top Overlay Row: Camera Presets + Envelope Sweep + (in Full Screen) Arm Switcher + Full Screen Toggle */}
            <div className="absolute top-3 left-3 right-3 z-20 flex items-start justify-between gap-2 pointer-events-none">
              <div className="flex flex-col items-start gap-2 pointer-events-none">
                <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
                  <div
                    role="group"
                    aria-label="Camera views"
                    className="inline-flex gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm"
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

                  {/* Arm Switcher inside Full Screen */}
                  {isFullscreen && (
                    <div
                      role="group"
                      aria-label="Switch robot configuration"
                      className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm"
                    >
                      {ROBOT_LIST.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => handleRobotSwitch(r.id)}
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

                {/* Work Envelope Sweep buttons inside 3D Screen */}
                <div
                  role="group"
                  aria-label="Work envelope sweep in 3D view"
                  className="pointer-events-auto inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm"
                >
                  <span className="px-1.5 text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                    Envelope
                  </span>
                  {ENVELOPE_MODES.map((m) => {
                    const active =
                      (tourActive && !showEnvelopeInTour ? 'off' : envelopeMode) === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        title={m.label}
                        onClick={() => handleSelectEnvelopeMode(m.id)}
                        className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-sky-700 text-white'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {m.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:bg-white transition-colors whitespace-nowrap shrink-0"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
                <span>{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
              </button>
            </div>

            {/* Bottom Overlay Row: Bottom-Left Joint Controller + Bottom-Right Task/Caption Controls */}
            <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 pointer-events-none">
              {/* Bottom-Left: Joint Controller Bar inside 3D Viewport */}
              <div className="pointer-events-auto w-full sm:w-68 rounded-xl border border-slate-200 bg-white/95 shadow-md">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => setHudJointOpen((o) => !o)}
                    className="flex items-center gap-1.5 text-left text-xs font-semibold text-slate-900"
                  >
                    {hudJointOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                    ) : (
                      <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                    )}
                    <span>Joints</span>
                    <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
                      ({fkOut.position.x.toFixed(2)}, {fkOut.position.y.toFixed(2)},{' '}
                      {fkOut.position.z.toFixed(2)}) m
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (tourActive) handleStopTask();
                      resetRobotHome(robotId);
                    }}
                    title="Reset joints to home"
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-sky-700 hover:bg-sky-50 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Home</span>
                  </button>
                </div>

                {hudJointOpen && (
                  <div className="border-t border-slate-100 px-3 py-2 space-y-2">
                    {robotConfig.joints.map((joint, idx) => {
                      const color = JOINT_COLORS[idx];
                      const val = activeQ[idx] ?? joint.home;
                      const step = joint.type === 'R' ? 0.5 : 0.01;
                      return (
                        <div key={joint.key} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <label
                              htmlFor={`hud-joint-${joint.key}`}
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
                            id={`hud-joint-${joint.key}`}
                            type="range"
                            min={joint.min}
                            max={joint.max}
                            step={step}
                            value={val}
                            onChange={(e) => {
                              if (tourActive) handleStopTask();
                              setJointValue(robotId, idx, Number(e.target.value));
                            }}
                            className="w-full h-1.5 cursor-pointer"
                            style={{ accentColor: color.hex }}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Bottom-Right (Normal View): Live Tour Caption Banner */}
              {!isFullscreen && tourActive && evalState && (
                <div className="pointer-events-auto sm:max-w-sm rounded-xl border border-slate-700/60 bg-slate-900/92 px-3.5 py-2.5 text-white shadow-md">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-sky-300">
                    <span>
                      {evalState.chapter === 'task' ? `Cycle ${cycleCount} · ` : ''}
                      {evalState.segmentLabel}
                    </span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {timeSec.toFixed(1)}s / {timeline.totalDuration.toFixed(1)}s
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-100">{evalState.caption}</p>
                </div>
              )}

              {/* Bottom-Right (Full Screen View): Task, Speed, Video Download & Caption Dock */}
              {isFullscreen && (
                <div className="pointer-events-auto w-full sm:w-auto sm:max-w-xl rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg space-y-2.5">
                  {selectedPartId && !(tourActive && evalState?.showPartLabels) && (
                <SelectedPartLabel3D
                  robotId={robotId}
                  q={activeQ}
                  selectedPartId={selectedPartId}
                  parts={robotConfig.parts}
                />
              )}
              {tourActive && evalState && (
                    <div className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-white">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-sky-300">
                        <span>
                          {evalState.chapter === 'task' ? `Cycle ${cycleCount} · ` : ''}
                          {evalState.segmentLabel}
                        </span>
                        <span className="font-mono tabular-nums text-slate-300">
                          {timeSec.toFixed(1)}s / {timeline.totalDuration.toFixed(1)}s
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-100">{evalState.caption}</p>
                    </div>
                  )}

                  {recordError && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                      {recordError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={tourActive ? handleStopTask : handleRunTask}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 whitespace-nowrap shrink-0"
                    >
                      {tourActive ? (
                        <Square className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>{tourActive ? 'Stop Task' : 'Run Task'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!tourActive) handleRunTask();
                        else setIsPlaying((p) => !p);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      {isPlaying ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>{isPlaying ? 'Pause' : 'Resume'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSkipIntro}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      <span>Skip Intro</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadVideo}
                      disabled={!videoSupport.supported}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Video className="h-3.5 w-3.5" />
                      <span>
                        {isRecording
                          ? `Recording ${progressPct}%`
                          : `Download (${videoSupport.label})`}
                      </span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
                    <div
                      role="group"
                      aria-label="Playback speed"
                      className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5"
                    >
                      {SPEEDS.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          disabled={isRecording}
                          onClick={() => setSpeed(sp)}
                          className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            speed === sp
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {sp}x
                        </button>
                      ))}
                    </div>

                    <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700">
                      <span className="whitespace-nowrap">Label Size</span>
                      <input
                        type="range"
                        min={10}
                        max={22}
                        step={1}
                        value={labelSize}
                        onChange={(e) => setLabelSize(Number(e.target.value))}
                        className="w-20 accent-sky-700 cursor-pointer"
                      />
                      <span className="font-mono tabular-nums">{labelSize}px</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Guided Tour & Task Cycle Timeline Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Guided Joint Tour &amp; Task: {robotConfig.task.title}
                </div>
                <p className="text-xs text-slate-600">{robotConfig.task.summary}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={tourActive ? handleStopTask : handleRunTask}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {tourActive ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{tourActive ? 'Stop Task' : 'Run Task'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadVideo}
                  disabled={!videoSupport.supported}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Video className="h-3.5 w-3.5" />
                  <span>
                    {isRecording
                      ? `Recording ${progressPct}% (Stop)`
                      : `Download Video (${videoSupport.label})`}
                  </span>
                </button>
              </div>
            </div>

            {recordError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {recordError}
              </div>
            )}

            {/* Playback & Scrubbing Controls */}
            <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleStepSegment(-1)}
                  aria-label="Previous step"
                  className="rounded-md border border-slate-200 p-2 text-slate-700 hover:bg-slate-100"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!tourActive) handleRunTask();
                    else setIsPlaying((p) => !p);
                  }}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="rounded-md border border-slate-200 bg-slate-900 p-2 text-white hover:bg-slate-800"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleStepSegment(1)}
                  aria-label="Next step"
                  className="rounded-md border border-slate-200 p-2 text-slate-700 hover:bg-slate-100"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleSkipIntro}
                  className="ml-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  Skip Intro
                </button>
              </div>

              <div className="flex-1 flex items-center gap-2.5">
                <input
                  type="range"
                  aria-label="Timeline scrub"
                  min={0}
                  max={timeline.totalDuration}
                  step={0.05}
                  value={timeSec}
                  onChange={(e) => {
                    setTourActive(true);
                    setIsPlaying(false);
                    setTimeSec(Number(e.target.value));
                  }}
                  className="w-full accent-sky-700 cursor-pointer"
                />
                <span className="font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                  {timeSec.toFixed(1)}s / {timeline.totalDuration.toFixed(1)}s
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Speed</span>
                <div
                  role="group"
                  aria-label="Playback speed"
                  className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5"
                >
                  {SPEEDS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      disabled={isRecording}
                      onClick={() => setSpeed(sp)}
                      className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                        speed === sp
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Part Label Text Size Slider */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5 text-xs">
              <label htmlFor="part-label-size" className="font-medium text-slate-700">
                Part Label Text Size (Intro &amp; Video)
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  id="part-label-size"
                  type="range"
                  min={10}
                  max={22}
                  step={1}
                  value={labelSize}
                  onChange={(e) => setLabelSize(Number(e.target.value))}
                  className="w-40 accent-sky-700 cursor-pointer"
                />
                <span className="w-10 text-right font-mono font-semibold text-slate-800 tabular-nums">
                  {labelSize}px
                </span>
              </div>
            </div>
          </div>

          {/* Envelope Sweep & Section Cut Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Work Envelope Sweep</span>
                <span className="text-[11px] text-slate-500">
                  Grows from each joint limit up to current arm position
                </span>
              </div>
              <div
                role="group"
                aria-label="Work envelope sweep stages"
                className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1"
              >
                {ENVELOPE_MODES.map((m) => {
                  const active =
                    (tourActive && !showEnvelopeInTour ? 'off' : envelopeMode) === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSelectEnvelopeMode(m.id)}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:w-64 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="section-cut-slider" className="font-semibold text-slate-700">
                  Section Cut (Y-Plane)
                </label>
                <span className="font-mono text-slate-600 tabular-nums">
                  {sectionCut === 100 ? 'Full' : `${sectionCut}%`}
                </span>
              </div>
              <input
                id="section-cut-slider"
                type="range"
                min={10}
                max={100}
                step={2}
                value={sectionCut}
                disabled={
                  (tourActive && !showEnvelopeInTour) ||
                  envelopeMode === 'off' ||
                  envelopeMode === 'curve'
                }
                onChange={(e) => setSectionCut(Number(e.target.value))}
                className="w-full accent-slate-900 cursor-pointer disabled:opacity-40"
              />
            </div>
          </div>
        </section>

        {/* Right/Bottom Zone: Joint Controls, Envelope Info & Part Inspector */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <JointSliders
              joints={robotConfig.joints}
              values={activeQ}
              onChange={(idx, val) => {
                if (tourActive) handleStopTask();
                setJointValue(robotId, idx, val);
              }}
              onResetHome={() => {
                if (tourActive) handleStopTask();
                resetRobotHome(robotId);
              }}
              examples={robotConfig.examples}
              onApplyExample={(exQ) => {
                if (tourActive) handleStopTask();
                setAllJoints(robotId, exQ);
              }}
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
            <div className="font-semibold text-slate-900 text-sm">Workspace Geometry</div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Shape</span>
              <span className="font-medium text-slate-900 text-right">
                {robotConfig.envelopeShape}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Approx. Volume</span>
              <span className="font-mono text-slate-800 text-right tabular-nums">
                {robotConfig.approxVolumeText}
              </span>
            </div>
            {robotId === 'scara' && (
              <p className="pt-1 border-t border-slate-100 text-amber-800">
                Dashed amber arc marks the straight-elbow (θ₂ = 0°) outer boundary at radius L₁ + L₂
                = 1.75 m.
              </p>
            )}
          </div>

          <PartInspector
            parts={robotConfig.parts}
            selectedPartId={selectedPartId}
            onClear={() => setSelectedPartId(null)}
          />

          <p className="text-[11px] text-slate-500 px-1">
            Dimensions are illustrative and 3D models are generic educational representations, not
            exact manufacturer replicas.
          </p>
        </aside>
      </div>
    </div>
  );
}
