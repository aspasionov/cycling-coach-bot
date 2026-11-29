export const C = {
  bg: '#111214',
  panel: '#1a1c1f',
  text: '#e8e8ea',
  muted: '#8b8f96',
  grid: '#2a2d32',
  blue: '#2f9de8',
  cyan: '#33c7d6',
  green: '#5dc152',
  orange: '#f7a520',
  red: '#e8463b',
  purple: '#a46ee8',
  yellow: '#f2d13d',
};

/** Garmin-like HR zone colors (Z1..Z5). */
export const HR_ZONE_COLORS = ['#9aa0a6', C.blue, C.green, C.orange, C.red];
/** Power zones Z1..Z7. */
export const POWER_ZONE_COLORS = ['#9aa0a6', C.blue, C.green, C.yellow, C.orange, C.red, C.purple];

export const SIZE = 1080;

export const vlConfig = {
  background: C.bg,
  padding: 40,
  font: 'Inter, Helvetica, Arial, DejaVu Sans, sans-serif',
  title: { color: C.text, fontSize: 40, fontWeight: 700, anchor: 'start', offset: 24, subtitleColor: C.muted, subtitleFontSize: 24, subtitlePadding: 10 },
  view: { stroke: null },
  axis: {
    labelColor: C.muted, titleColor: C.muted, gridColor: C.grid, domainColor: C.grid, tickColor: C.grid,
    labelFontSize: 20, titleFontSize: 20, titleFontWeight: 500, labelPadding: 8,
  },
  legend: { labelColor: C.text, titleColor: C.muted, labelFontSize: 20, titleFontSize: 20, orient: 'top', symbolSize: 240 },
  text: { color: C.text, fontSize: 20 },
  bar: { cornerRadiusEnd: 4 },
} as const;
