import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { JOINT_COLORS } from '../../constants/jointColors.js';

const CHART_METRICS = [
  { id: 'all', label: 'All 3 Graphs' },
  { id: 'position', label: 'Position q(t)' },
  { id: 'velocity', label: 'Velocity q̇(t)' },
  { id: 'acceleration', label: 'Acceleration q̈(t)' },
];

/**
 * Renders live Recharts Position, Velocity, and Acceleration graphs per joint
 * with a synchronized playback time cursor and joint speed-limit reference lines.
 */
export default function JointTrajectoryCharts({
  joints,
  plan,
  currentTime = 0,
  onScrubTime,
}) {
  const [viewMode, setViewMode] = useState('all');
  const [visibleJoints, setVisibleJoints] = useState([true, true, true]);

  const chartData = useMemo(() => {
    if (!plan?.samples?.length) return [];
    // Downsample slightly if needed for crisp responsive rendering
    const samples = plan.samples;
    const stride = samples.length > 180 ? 2 : 1;
    const rows = [];
    for (let i = 0; i < samples.length; i += stride) {
      const s = samples[i];
      rows.push({
        t: Number(s.t.toFixed(2)),
        p0: Number(s.q[0].toFixed(3)),
        p1: Number(s.q[1].toFixed(3)),
        p2: Number(s.q[2].toFixed(3)),
        v0: Number(s.qd[0].toFixed(3)),
        v1: Number(s.qd[1].toFixed(3)),
        v2: Number(s.qd[2].toFixed(3)),
        a0: Number(s.qdd[0].toFixed(3)),
        a1: Number(s.qdd[1].toFixed(3)),
        a2: Number(s.qdd[2].toFixed(3)),
      });
    }
    return rows;
  }, [plan]);

  const toggleJoint = (idx) => {
    setVisibleJoints((prev) => prev.map((v, i) => (i === idx ? !v : v)));
  };

  if (!chartData.length) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
        Add at least 2 waypoints to plot Position, Velocity, and Acceleration graphs.
      </div>
    );
  }

  const cursorX = Number(currentTime.toFixed(2));

  const renderChart = (title, prefix, unitSuffix, showSpeedLimit = false) => (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-900">{title}</div>
        <span className="font-mono text-[11px] text-slate-500">{unitSuffix}</span>
      </div>

      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={chartData}
            margin={{ top: 8, right: 16, left: -8, bottom: 4 }}
            onClick={(state) => {
              if (state && typeof state.activeLabel === 'number' && onScrubTime) {
                onScrubTime(state.activeLabel);
              }
            }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis
              dataKey="t"
              type="number"
              domain={[0, 'dataMax']}
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickFormatter={(v) => `${v}s`}
            />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={48} />
            <Tooltip
              labelFormatter={(v) => `Time: ${v} s`}
              contentStyle={{
                fontSize: '11px',
                borderRadius: '8px',
                borderColor: '#cbd5e1',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '11px' }} />

            <ReferenceLine
              x={cursorX}
              stroke="#0f172a"
              strokeWidth={1.5}
              strokeDasharray="4 2"
            />

            {showSpeedLimit && (
              <>
                <ReferenceLine
                  y={plan.speedLimits[0]}
                  stroke="#dc2626"
                  strokeDasharray="3 3"
                  strokeOpacity={0.45}
                />
                <ReferenceLine
                  y={-plan.speedLimits[0]}
                  stroke="#dc2626"
                  strokeDasharray="3 3"
                  strokeOpacity={0.45}
                />
              </>
            )}

            {joints.map((joint, idx) =>
              visibleJoints[idx] ? (
                <Line
                  key={joint.key}
                  type="monotone"
                  dataKey={`${prefix}${idx}`}
                  name={`J${idx + 1} (${joint.symbol}, ${joint.unit}${unitSuffix === 'Position' ? '' : unitSuffix.includes('/s²') ? '/s²' : '/s'})`}
                  stroke={JOINT_COLORS[idx].hex}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              ) : null
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-700">Joint Channels:</span>
          {joints.map((joint, idx) => (
            <button
              key={joint.key}
              type="button"
              onClick={() => toggleJoint(idx)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                visibleJoints[idx]
                  ? 'border-slate-300 bg-slate-50 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-400'
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor: visibleJoints[idx] ? JOINT_COLORS[idx].hex : '#cbd5e1',
                }}
              />
              <span>
                J{idx + 1} ({joint.symbol})
              </span>
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Graph view mode"
          className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1"
        >
          {CHART_METRICS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setViewMode(m.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                viewMode === m.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`grid gap-4 ${viewMode === 'all' ? 'lg:grid-cols-3' : 'grid-cols-1'}`}>
        {(viewMode === 'all' || viewMode === 'position') &&
          renderChart('Joint Position q(t)', 'p', 'Position (° or m)')}
        {(viewMode === 'all' || viewMode === 'velocity') &&
          renderChart('Joint Velocity q̇(t)', 'v', 'Velocity (°/s or m/s)', true)}
        {(viewMode === 'all' || viewMode === 'acceleration') &&
          renderChart('Joint Acceleration q̈(t)', 'a', 'Acceleration (°/s² or m/s²)')}
      </div>
    </div>
  );
}
