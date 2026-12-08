import { JOINT_COLORS } from '../constants/jointColors.js';

export default function JointSliders({
  joints,
  values,
  onChange,
  onResetHome,
  examples = [],
  onApplyExample,
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Joint Controls</h3>
        <button
          type="button"
          onClick={onResetHome}
          className="text-xs font-medium text-sky-700 hover:underline whitespace-nowrap shrink-0"
        >
          Reset Home
        </button>
      </div>

      <div className="space-y-3.5">
        {joints.map((joint, idx) => {
          const color = JOINT_COLORS[idx];
          const val = values[idx] ?? joint.home;
          const step = joint.type === 'R' ? 0.5 : 0.01;
          return (
            <div key={joint.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label
                  htmlFor={`slider-${joint.key}`}
                  className="flex items-center gap-2 font-medium text-slate-800"
                >
                  <span
                    className="inline-flex h-5 w-6 items-center justify-center rounded text-[11px] font-bold text-white shrink-0"
                    style={{ backgroundColor: color.hex }}
                  >
                    {color.tag}
                  </span>
                  <span className="truncate">
                    {joint.label} ({joint.symbol}, {joint.type})
                  </span>
                </label>
                <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                  {val.toFixed(joint.type === 'R' ? 1 : 3)} {joint.unit}
                </span>
              </div>
              <input
                id={`slider-${joint.key}`}
                type="range"
                min={joint.min}
                max={joint.max}
                step={step}
                value={val}
                onChange={(e) => onChange(idx, Number(e.target.value))}
                className="w-full cursor-pointer"
                style={{ accentColor: color.hex }}
              />
              <div className="flex justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                <span>
                  {joint.min} {joint.unit}
                </span>
                <span>
                  {joint.max} {joint.unit}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {examples.length > 0 && (
        <div className="pt-2 border-t border-slate-100">
          <div className="text-xs font-medium text-slate-500 mb-2">Example Poses</div>
          <div className="flex flex-wrap gap-1.5">
            {examples.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => onApplyExample(ex.q)}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
