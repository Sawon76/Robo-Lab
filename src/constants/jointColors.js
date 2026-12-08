/**
 * Shared joint color palette used identically across 3D models, sliders, graphs, and diagrams.
 * Never rely on color alone: always pair with J1/J2/J3 labels and symbols.
 */
export const JOINT_COLORS = [
  {
    index: 0,
    tag: 'J1',
    hex: '#0284c7', // Azure Blue
    textClass: 'text-sky-700',
    bgClass: 'bg-sky-600',
    softBgClass: 'bg-sky-50',
    borderClass: 'border-sky-200',
  },
  {
    index: 1,
    tag: 'J2',
    hex: '#d97706', // Amber
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-600',
    softBgClass: 'bg-amber-50',
    borderClass: 'border-amber-200',
  },
  {
    index: 2,
    tag: 'J3',
    hex: '#059669', // Emerald
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-600',
    softBgClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
  },
];

export const MACHINE_PALETTE = {
  castIron: '#334155',
  darkFrame: '#1e293b',
  steel: '#cbd5e1',
  brushedSteel: '#94a3b8',
  copperAccent: '#b45309',
  cableDark: '#0f172a',
  highlight: '#38bdf8',
};
