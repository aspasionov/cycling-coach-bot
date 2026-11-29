import { C } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface TimelinePoint { min: number; power?: number | null; hr?: number | null; cadence?: number | null; altitude?: number | null }

const W = 900;

/** Power / HR / cadence over time, stacked panels sharing the time axis. */
export const timelineSpec = (pts: TimelinePoint[], subtitle: string, ftp?: number, maxHr?: number): VlSpec => {
  const hasPower = pts.some((p) => p.power != null);
  const hasHr = pts.some((p) => p.hr != null);
  const hasCad = pts.some((p) => p.cadence != null);
  const x = { field: 'min', type: 'quantitative', title: 'час від старту, хв', axis: { tickMinStep: 5 } } as const;
  const panels: object[] = [];

  if (hasPower) {
    panels.push({
      width: W, height: 330,
      title: { text: 'Потужність, W (згладжено 30 с)', fontSize: 24, color: C.orange, anchor: 'start' },
      layer: [
        {
          data: { values: pts },
          mark: { type: 'area', color: C.orange, opacity: 0.25, interpolate: 'monotone', line: { color: C.orange, strokeWidth: 2.5 } },
          encoding: { x: { ...x, title: null }, y: { field: 'power', type: 'quantitative', title: 'W' } },
        },
        ...(ftp
          ? [{
              data: { values: [{ y: ftp, label: `FTP ${ftp} W` }] },
              layer: [
                { mark: { type: 'rule', color: C.text, strokeDash: [8, 6], strokeWidth: 2 }, encoding: { y: { field: 'y', type: 'quantitative' } } },
                { mark: { type: 'text', align: 'left', dx: 6, dy: -12, x: 0, fontSize: 18, color: C.text }, encoding: { y: { field: 'y', type: 'quantitative' }, text: { field: 'label' } } },
              ],
            }]
          : []),
      ],
    });
  }
  if (hasHr) {
    panels.push({
      width: W, height: 220,
      title: { text: 'Пульс, bpm', fontSize: 24, color: C.red, anchor: 'start' },
      layer: [
        {
          data: { values: pts },
          mark: { type: 'line', color: C.red, strokeWidth: 3, interpolate: 'monotone' },
          encoding: { x: { ...x, title: hasCad ? null : x.title }, y: { field: 'hr', type: 'quantitative', title: 'bpm', scale: { zero: false } } },
        },
        ...(maxHr
          ? [{ data: { values: [{ y: maxHr }] }, mark: { type: 'rule', color: C.muted, strokeDash: [4, 6] }, encoding: { y: { field: 'y', type: 'quantitative' } } }]
          : []),
      ],
    });
  }
  if (hasCad) {
    panels.push({
      width: W, height: 160,
      title: { text: 'Каденс, rpm', fontSize: 24, color: C.cyan, anchor: 'start' },
      data: { values: pts.filter((p) => (p.cadence ?? 0) > 0) },
      mark: { type: 'line', color: C.cyan, strokeWidth: 2.5, interpolate: 'monotone' },
      encoding: { x, y: { field: 'cadence', type: 'quantitative', title: 'rpm', scale: { zero: false } } },
    });
  }
  return { title: { text: 'Хронологія заїзду', subtitle }, vconcat: panels, spacing: 30 } as VlSpec;
};
