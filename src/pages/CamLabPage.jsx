import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Download,
  Eye,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Route,
  Upload,
} from 'lucide-react';
import RoboScene from '../components/three/RoboScene.jsx';
import CartesianModel from '../robots/models/CartesianModel.jsx';
import WorkEnvelope from '../features/envelope/WorkEnvelope.jsx';
import CamWorkpiece3D from '../features/cam/CamWorkpiece3D.jsx';
import { GCODE_SAMPLES, getCamSampleById } from '../features/cam/gcodeSamples.js';
import {
  getTimeForLine,
  parseGcodeProgram,
  sampleCamProgramAtTime,
} from '../features/cam/gcodeParser.js';
import { downloadBlob } from '../features/recorder/VideoRecorder.js';
import { JOINT_COLORS } from '../constants/jointColors.js';

const VIEW_PRESETS = [
  { id: '3d', label: '3D' },
  { id: 'zoom', label: 'Zoom' },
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

const TOOL_DIAMETERS_MM = [3, 6, 12, 20];
const PLAY_SPEEDS = [0.5, 1, 2, 4];

const WORKFLOW_STAGES = [
  {
    id: 'cad',
    step: '01',
    title: 'CAD Geometry',
    subtitle: '3D part dimensions',
    detail:
      'Designers first define the physical part geometry (such as an 80 × 60 mm stepped pocket or curved boss) inside CAD software, along with raw stock dimensions and an origin datum (X0, Y0, Z0).',
  },
  {
    id: 'cam',
    step: '02',
    title: 'CAM Toolpath',
    subtitle: 'Cutter offsets & passes',
    detail:
      'CAM software selects a cutter diameter (for example, a 12 mm flat end-mill), offsets tool centers by the tool radius, and plans safe rapid retracts (G00) vs. depth-stepped cutting passes.',
  },
  {
    id: 'post',
    step: '03',
    title: 'Post-Processor',
    subtitle: 'Dialect & syntax translation',
    detail:
      'A post-processor translates generic toolpath curves into controller-specific G-code commands: setting G21 (mm), G90 (absolute), G17 (XY arcs), feedrates (F), and spindle M03/M05 calls.',
  },
  {
    id: 'gcode',
    step: '04',
    title: 'G-Code Program',
    subtitle: 'Line-by-line commands',
    detail:
      'Plain-text instructions tell the machine exactly where to travel next: G00 for fast positioning above the stock, G01 for straight cuts, and G02/G03 for clockwise/counter-clockwise circular arcs.',
  },
  {
    id: 'machine',
    step: '05',
    title: 'Cartesian PPP Axes',
    subtitle: 'Physical X, Y, Z motion',
    detail:
      'The Cartesian gantry drives three perpendicular prismatic joints (J1 X-bridge, J2 Y-carriage, J3 Z-ram). Because its Jacobian is the 3×3 identity matrix, G-code (X, Y, Z) maps directly to joint motion with zero singularities.',
  },
];

export default function CamLabPage() {
  const initialSample = GCODE_SAMPLES[0];

  const [mode, setMode] = useState(initialSample.mode); // 'router' | 'printer'
  const [selectedSampleId, setSelectedSampleId] = useState(initialSample.id);
  const [gcodeText, setGcodeText] = useState(initialSample.code);
  const [toolDiameterMm, setToolDiameterMm] = useState(initialSample.recommendedToolMm);
  const [codePanelMode, setCodePanelMode] = useState('trace'); // 'trace' | 'edit'

  const [viewPreset, setViewPreset] = useState('3d');
  const [showToolpath, setShowToolpath] = useState(true);
  const [envelopeMode, setEnvelopeMode] = useState('off');
  const [hudToolsOpen, setHudToolsOpen] = useState(false);

  // Full screen state
  const stageContainerRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [uploadNotice, setUploadNotice] = useState(null);
  const [activeStageId, setActiveStageId] = useState('cam');

  const fileInputRef = useRef(null);
  const activeLineRef = useRef(null);
  const traceContainerRef = useRef(null);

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
      setHudToolsOpen(true);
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

  const parsed = useMemo(() => parseGcodeProgram(gcodeText, { mode }), [gcodeText, mode]);

  // Clamp playback time if edited G-code shortens duration
  useEffect(() => {
    setCurrentTime((prev) => Math.min(prev, parsed.totalDuration));
  }, [parsed.totalDuration]);

  // Playback RAF loop
  useEffect(() => {
    if (!isPlaying || parsed.totalDuration <= 0) return undefined;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now) => {
      const dt = Math.min((now - lastTs) / 1000, 0.08) * playSpeed;
      lastTs = now;

      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= parsed.totalDuration) {
          setIsPlaying(false);
          return parsed.totalDuration;
        }
        return next;
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playSpeed, parsed.totalDuration]);

  const sampleState = useMemo(
    () => sampleCamProgramAtTime(parsed, currentTime),
    [parsed, currentTime]
  );

  // Gently keep active line visible inside the trace box without scrolling the outer page
  useEffect(() => {
    if (codePanelMode !== 'trace' || !activeLineRef.current || !traceContainerRef.current) return;
    const container = traceContainerRef.current;
    const item = activeLineRef.current;
    const itemTop = item.offsetTop;
    const itemBottom = itemTop + item.offsetHeight;
    if (itemTop < container.scrollTop + 20) {
      container.scrollTop = Math.max(0, itemTop - 20);
    } else if (itemBottom > container.scrollTop + container.clientHeight - 20) {
      container.scrollTop = itemBottom - container.clientHeight + 20;
    }
  }, [sampleState.activeLineNumber, codePanelMode]);

  const handleSelectSample = (sampleId) => {
    const sample = getCamSampleById(sampleId);
    setIsPlaying(false);
    setCurrentTime(0);
    setUploadNotice(null);
    setSelectedSampleId(sample.id);
    setMode(sample.mode);
    setToolDiameterMm(sample.recommendedToolMm);
    setGcodeText(sample.code);
  };

  const handleSwitchMode = (nextMode) => {
    if (nextMode === mode) return;
    setIsPlaying(false);
    setCurrentTime(0);
    setUploadNotice(null);

    if (nextMode === 'printer') {
      const printerSample = GCODE_SAMPLES.find((s) => s.mode === 'printer');
      if (printerSample) {
        setMode('printer');
        setSelectedSampleId(printerSample.id);
        setToolDiameterMm(printerSample.recommendedToolMm);
        setGcodeText(printerSample.code);
        return;
      }
    } else {
      const routerSample = GCODE_SAMPLES.find((s) => s.mode === 'router');
      if (routerSample) {
        setMode('router');
        setSelectedSampleId(routerSample.id);
        setToolDiameterMm(routerSample.recommendedToolMm);
        setGcodeText(routerSample.code);
        return;
      }
    }
    setMode(nextMode);
  };

  const handleUploadGcode = async (e) => {
    setUploadNotice(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      if (!text.trim()) {
        setUploadNotice('Selected file is empty.');
        return;
      }
      setIsPlaying(false);
      setCurrentTime(0);
      setSelectedSampleId('custom');
      setGcodeText(text);
    } catch {
      setUploadNotice('Could not read the selected G-code file.');
    }
  };

  const handleDownloadGcode = () => {
    const ext = mode === 'printer' ? 'gcode' : 'nc';
    const blob = new Blob([gcodeText], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, `robolab-${selectedSampleId || 'program'}.${ext}`);
  };

  const activeStage =
    WORKFLOW_STAGES.find((st) => st.id === activeStageId) || WORKFLOW_STAGES[0];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-5 space-y-5">
      {/* Header & Machine Mode Toggle */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            CAM Lab · G-Code &amp; Cartesian Machining
          </h1>
          <p className="text-sm text-slate-600">
            Write or upload G-code, switch between CNC milling removal and 3D filament printing, and inspect live toolpaths on the Cartesian (PPP) gantry.
          </p>
        </div>

        <div
          role="group"
          aria-label="CAM process mode"
          className="inline-flex rounded-lg bg-slate-200/75 p-1 self-start lg:self-auto"
        >
          <button
            type="button"
            onClick={() => handleSwitchMode('router')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'router'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            CNC Router (Subtractive)
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('printer')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'printer'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            3D Printer (Additive)
          </button>
        </div>
      </div>

      {/* Main Two-Column CAM Sandbox */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: 3D Gantry & Workpiece + Playback Strip */}
        <section className="lg:col-span-7 space-y-3">
          <div
            ref={stageContainerRef}
            className={
              isFullscreen
                ? 'fixed inset-0 z-50 bg-slate-100'
                : 'relative h-[430px] sm:h-[500px] lg:h-[550px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100'
            }
          >
            <RoboScene robotId="cartesian" q={sampleState.q} viewPreset={viewPreset}>
              <CartesianModel
                q={sampleState.q}
                toolMode={mode}
                toolDiameterMm={toolDiameterMm}
                spindleOn={isPlaying && sampleState.spindleOn}
              />
              <CamWorkpiece3D
                mode={mode}
                parsed={parsed}
                currentTime={currentTime}
                toolDiameterMm={toolDiameterMm}
                showToolpath={showToolpath}
              />
              <WorkEnvelope robotId="cartesian" q={sampleState.q} mode={envelopeMode} />
            </RoboScene>

            {/* Top HUD */}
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

                  <button
                    type="button"
                    onClick={() => setShowToolpath((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold shadow-sm transition-colors ${
                      showToolpath
                        ? 'bg-sky-700 text-white'
                        : 'bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Route className="h-3.5 w-3.5" />
                    <span>Toolpath</span>
                  </button>

                  {isFullscreen && (
                    <div
                      role="group"
                      aria-label="Full screen process mode"
                      className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
                    >
                      <button
                        type="button"
                        onClick={() => handleSwitchMode('router')}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          mode === 'router'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        CNC Router
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchMode('printer')}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          mode === 'printer'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        3D Printer
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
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

                  {isFullscreen && (
                    <div
                      role="group"
                      aria-label="Built-in G-code samples"
                      className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
                    >
                      {GCODE_SAMPLES.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => handleSelectSample(s.id)}
                          className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            selectedSampleId === s.id
                              ? 'bg-sky-700 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 pointer-events-auto">
                {/* Toolpath legend */}
                <div className="hidden sm:flex rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3 border-t-2 border-dashed border-red-600" />
                    G00 Rapid
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3 bg-sky-600/60" />
                    Planned
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3 bg-emerald-600" />
                    Done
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

            {/* Bottom HUD: Left Machine Telemetry + Tooling + Right Full-Screen Playback Dock */}
            <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 pointer-events-none">
              {/* Bottom-Left: Workpiece Telemetry & Collapsible Tool Diameter Selector */}
              <div className="pointer-events-auto w-full sm:w-auto sm:max-w-md rounded-xl border border-slate-200 bg-white shadow-md">
                <div className="px-3 py-2 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setHudToolsOpen((o) => !o)}
                    className="flex items-center gap-1.5 text-left text-xs font-semibold text-slate-900"
                  >
                    {hudToolsOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                    ) : (
                      <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                    )}
                    <span className="font-mono tabular-nums">
                      X {sampleState.posMm.x.toFixed(1)} · Y {sampleState.posMm.y.toFixed(1)} · Z{' '}
                      {sampleState.posMm.z.toFixed(1)} mm
                    </span>
                  </button>
                  {sampleState.activeLineNumber && (
                    <span className="font-mono text-[11px] font-semibold text-sky-800 whitespace-nowrap">
                      L{sampleState.activeLineNumber} · {sampleState.gMode}
                    </span>
                  )}
                </div>

                <div className="border-t border-slate-100 px-3 py-1.5 flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-600 tabular-nums">
                  <span>
                    <strong style={{ color: JOINT_COLORS[0].hex }}>x</strong>=
                    {sampleState.q[0].toFixed(3)}m
                  </span>
                  <span>
                    <strong style={{ color: JOINT_COLORS[1].hex }}>y</strong>=
                    {sampleState.q[1].toFixed(3)}m
                  </span>
                  <span>
                    <strong style={{ color: JOINT_COLORS[2].hex }}>z</strong>=
                    {sampleState.q[2].toFixed(3)}m
                  </span>
                  <span>
                    {mode === 'router' ? 'Spindle' : 'Extruder'}:{' '}
                    <strong className={sampleState.spindleOn ? 'text-emerald-700' : 'text-slate-700'}>
                      {sampleState.spindleOn ? 'ON' : 'OFF'}
                    </strong>
                  </span>
                </div>

                {hudToolsOpen && (
                  <div className="border-t border-slate-100 px-3 py-2 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-700">
                        {mode === 'router' ? 'End-Mill Size' : 'Bead Width'}
                      </span>
                      <div className="inline-flex rounded-md bg-slate-100 p-0.5 text-[11px]">
                        {TOOL_DIAMETERS_MM.map((diam) => (
                          <button
                            key={diam}
                            type="button"
                            onClick={() => setToolDiameterMm(diam)}
                            className={`rounded px-2 py-0.5 font-mono font-semibold ${
                              toolDiameterMm === diam
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600'
                            }`}
                          >
                            {diam}mm
                          </button>
                        ))}
                      </div>
                    </div>

                    {sampleState.activeLineNumber && (
                      <div className="rounded bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-sky-200 truncate">
                        L{sampleState.activeLineNumber}:{' '}
                        {parsed.lines[sampleState.activeLineNumber - 1]?.raw || ''}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom-Right (Full Screen): Machining Playback & Metrics Dock */}
              {isFullscreen && (
                <div className="pointer-events-auto w-full sm:w-auto sm:max-w-lg rounded-xl border border-slate-200 bg-white p-3 shadow-lg space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={parsed.totalDuration <= 0}
                        onClick={() => {
                          if (currentTime >= parsed.totalDuration - 1e-4) {
                            setCurrentTime(0);
                          }
                          setIsPlaying((p) => !p);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isPlaying
                            ? 'Pause'
                            : currentTime >= parsed.totalDuration - 1e-4 && parsed.totalDuration > 0
                              ? 'Replay'
                              : mode === 'router'
                                ? 'Run Milling'
                                : 'Run Print'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setCurrentTime(0);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset</span>
                      </button>

                      <div className="inline-flex rounded-md bg-slate-100 p-0.5 text-[11px]">
                        {PLAY_SPEEDS.map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => setPlaySpeed(sp)}
                            className={`rounded px-2 py-0.5 font-mono font-semibold ${
                              playSpeed === sp
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600'
                            }`}
                          >
                            {sp}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                      {currentTime.toFixed(1)}s / {parsed.totalDuration.toFixed(1)}s
                    </span>
                  </div>

                  <input
                    type="range"
                    aria-label="Full screen machining progress scrub"
                    min={0}
                    max={Math.max(0.1, parsed.totalDuration)}
                    step={0.05}
                    value={currentTime}
                    disabled={parsed.totalDuration <= 0}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setCurrentTime(Number(e.target.value));
                    }}
                    className="w-full h-1.5 accent-sky-700 cursor-pointer disabled:opacity-40"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600 font-mono tabular-nums">
                    <span>Rapid: {parsed.rapidLengthMm.toFixed(1)} mm</span>
                    <span>
                      {mode === 'router' ? 'Cut' : 'Print'}: {parsed.cutLengthMm.toFixed(1)} mm
                    </span>
                    <span>Cycle: {parsed.totalDuration.toFixed(1)} s</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Playback & Quantitative Metrics Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={parsed.totalDuration <= 0}
                  onClick={() => {
                    if (currentTime >= parsed.totalDuration - 1e-4) {
                      setCurrentTime(0);
                    }
                    setIsPlaying((p) => !p);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>
                    {isPlaying
                      ? 'Pause'
                      : currentTime >= parsed.totalDuration - 1e-4 && parsed.totalDuration > 0
                        ? 'Replay'
                        : mode === 'router'
                          ? 'Run Milling'
                          : 'Run Print'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentTime(0);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Stock</span>
                </button>

                <div
                  role="group"
                  aria-label="Simulation speed"
                  className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 text-xs"
                >
                  {PLAY_SPEEDS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setPlaySpeed(sp)}
                      className={`rounded-md px-2 py-1 font-mono font-semibold transition-colors ${
                        playSpeed === sp
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>

              <span className="font-mono text-xs text-slate-600 tabular-nums">
                {currentTime.toFixed(1)}s / {parsed.totalDuration.toFixed(1)}s
              </span>
            </div>

            <input
              type="range"
              aria-label="Machining progress scrub"
              min={0}
              max={Math.max(0.1, parsed.totalDuration)}
              step={0.05}
              value={currentTime}
              disabled={parsed.totalDuration <= 0}
              onChange={(e) => {
                setIsPlaying(false);
                setCurrentTime(Number(e.target.value));
              }}
              className="w-full accent-sky-700 cursor-pointer disabled:opacity-40"
            />

            {/* Path Length & Cycle Time Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 border-t border-slate-100 text-xs">
              <div>
                <div className="text-slate-500">Rapid Travel (G00)</div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  {parsed.rapidLengthMm.toFixed(1)} mm
                </div>
              </div>
              <div>
                <div className="text-slate-500">
                  {mode === 'router' ? 'Cutting Path' : 'Extrusion Path'}
                </div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  {parsed.cutLengthMm.toFixed(1)} mm
                </div>
              </div>
              <div>
                <div className="text-slate-500">Estimated Cycle Time</div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  {parsed.totalDuration.toFixed(1)} s
                </div>
              </div>
              <div>
                <div className="text-slate-500">Workpiece Datum</div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  160×120×24 mm
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Samples, Tool Diameter, Upload & Synchronized G-Code Editor */}
        <aside className="lg:col-span-5 space-y-4">
          {/* 1. Samples, Tool Diameter & Upload */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">
                Sample Programs &amp; Tooling
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload .nc / .gcode</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadGcode}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Save</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".nc,.gcode,.txt,.tap,.cnc"
                  onChange={handleUploadGcode}
                  className="hidden"
                />
              </div>
            </div>

            {uploadNotice && (
              <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                {uploadNotice}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {GCODE_SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => handleSelectSample(sample.id)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    selectedSampleId === sample.id
                      ? 'border-sky-700 bg-sky-50 text-sky-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {sample.name}
                </button>
              ))}
            </div>

            {/* Cutter / Bead Diameter Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <span className="text-xs font-medium text-slate-700">
                {mode === 'router' ? 'End-Mill Diameter' : 'Nozzle Bead Width'}
              </span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
                {TOOL_DIAMETERS_MM.map((diam) => (
                  <button
                    key={diam}
                    type="button"
                    onClick={() => setToolDiameterMm(diam)}
                    className={`rounded-md px-2.5 py-1 font-mono font-semibold transition-colors ${
                      toolDiameterMm === diam
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {diam} mm
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 2. G-Code Validation & Line-Highlighted Editor */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">G-Code Program</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setCodePanelMode('trace')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    codePanelMode === 'trace'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Live Trace</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCodePanelMode('edit')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    codePanelMode === 'edit'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>Edit Code</span>
                </button>
              </div>
            </div>

            {/* Parse & Travel Limit Status */}
            {parsed.valid ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 flex items-center gap-2 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Verified {parsed.segments.length} motion segments · All coordinates inside Cartesian workspace limits.
                </span>
              </div>
            ) : (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-1 text-xs text-red-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                  <span>{parsed.errors.length} G-Code Error(s) Found</span>
                </div>
                <ul className="space-y-0.5 pl-5 list-disc">
                  {parsed.errors.slice(0, 4).map((err, idx) => (
                    <li key={idx}>{err.message}</li>
                  ))}
                </ul>
              </div>
            )}

            {codePanelMode === 'trace' ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Click any motion line to jump the machine there</span>
                  <span>{parsed.lines.length} lines</span>
                </div>
                <div
                  ref={traceContainerRef}
                  className="h-80 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 font-mono text-xs divide-y divide-slate-100"
                >
                  {parsed.lines.map((line) => {
                    const isActive = sampleState.activeLineNumber === line.lineNumber;
                    const hasError = !!line.error;
                    return (
                      <button
                        key={line.lineNumber}
                        ref={isActive ? activeLineRef : null}
                        type="button"
                        onClick={() => {
                          const targetTime = getTimeForLine(parsed, line.lineNumber);
                          if (targetTime !== null) {
                            setIsPlaying(false);
                            setCurrentTime(targetTime + 0.001);
                          }
                        }}
                        className={`w-full text-left px-2.5 py-1.5 flex items-start gap-2.5 transition-colors ${
                          hasError
                            ? 'bg-red-50 text-red-900'
                            : isActive
                              ? 'bg-sky-100 text-sky-950 font-semibold'
                              : 'hover:bg-white text-slate-700'
                        }`}
                      >
                        <span className="w-6 shrink-0 text-right text-[11px] text-slate-400 tabular-nums select-none">
                          {line.lineNumber}
                        </span>
                        <span className="whitespace-pre-wrap break-all flex-1">
                          {line.raw || ' '}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    Supports G00, G01, G02/G03 (I,J or R), G20/G21, G28, G90/G91, M03/M05
                  </span>
                  <button
                    type="button"
                    onClick={() => setCodePanelMode('trace')}
                    className="font-semibold text-sky-700 hover:text-sky-900"
                  >
                    Done Editing
                  </button>
                </div>
                <textarea
                  aria-label="G-code program editor"
                  value={gcodeText}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setCurrentTime(0);
                    setSelectedSampleId('custom');
                    setGcodeText(e.target.value);
                  }}
                  spellCheck={false}
                  className="h-80 w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-900 leading-relaxed focus:border-sky-600 focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Bottom Educational Diagram: CAD -> CAM -> Post-Processor -> G-Code -> Machine */}
      <section
        aria-label="CAD to CAM machining workflow"
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            How Digital Designs Become Physical Parts: CAD to Machine Pipeline
          </h2>
          <span className="text-xs text-slate-500">
            Click any stage below to inspect how it connects to this simulation
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {WORKFLOW_STAGES.map((stage, idx) => {
            const selected = stage.id === activeStage.id;
            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => setActiveStageId(stage.id)}
                className={`text-left rounded-lg border p-3 transition-colors ${
                  selected
                    ? 'border-sky-700 bg-sky-50/70'
                    : 'border-slate-200 bg-slate-50 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                  <span>Step {stage.step}</span>
                  {idx < WORKFLOW_STAGES.length - 1 && <span aria-hidden="true">→</span>}
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">{stage.title}</div>
                <div className="text-xs text-slate-600">{stage.subtitle}</div>
              </button>
            );
          })}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:text-sm text-slate-700 leading-relaxed">
          <strong className="text-slate-900">{activeStage.title}:</strong> {activeStage.detail}
        </div>
      </section>
    </div>
  );
}
