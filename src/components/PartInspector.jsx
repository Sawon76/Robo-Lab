import { JOINT_COLORS } from '../constants/jointColors.js';

export default function PartInspector({ parts, selectedPartId, onClear }) {
  const part = selectedPartId ? parts[selectedPartId] : null;
  const jointColor =
    part && part.jointIndex !== null && part.jointIndex !== undefined
      ? JOINT_COLORS[part.jointIndex]
      : null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Part Inspector</h3>
        {part && (
          <button
            type="button"
            onClick={onClear}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 whitespace-nowrap shrink-0"
          >
            Clear
          </button>
        )}
      </div>

      {!part ? (
        <p className="mt-2 text-xs text-slate-500">
          Click any part on the 3D robot model (base, motor, bearing, link, slide, or gripper) to
          highlight it and inspect its mechanical role and motion axis.
        </p>
      ) : (
        <dl className="mt-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500">Part</dt>
            <dd className="font-semibold text-slate-900 text-right flex items-center gap-1.5">
              {jointColor && (
                <span
                  className="inline-block rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                  style={{ backgroundColor: jointColor.hex }}
                >
                  {jointColor.tag}
                </span>
              )}
              <span>{part.name}</span>
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Job</dt>
            <dd className="mt-0.5 text-slate-800">{part.job}</dd>
          </div>
          <div className="flex items-start justify-between gap-2 pt-1 border-t border-slate-100">
            <dt className="text-slate-500 shrink-0">Joint Type</dt>
            <dd className="font-medium text-slate-900 text-right">{part.jointType}</dd>
          </div>
          <div className="flex items-start justify-between gap-2">
            <dt className="text-slate-500 shrink-0">Motion Axis</dt>
            <dd className="font-medium text-slate-900 text-right">{part.motionAxis}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}
