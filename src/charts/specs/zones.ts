import { C, HR_ZONE_COLORS, POWER_ZONE_COLORS } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface ZoneRow { zone: string; range: string; seconds: number }

const block = (title: string, rows: ZoneRow[], colors: string[]) => {
  const total = rows.reduce((s, r) => s + r.seconds, 0) || 1;
  const values = rows.map((r) => ({
    ...r,
    pct: r.seconds / total,
    label: `${Math.floor(r.seconds / 3600)}:${String(Math.round((r.seconds % 3600) / 60)).padStart(2, '0')}  ·  ${Math.round((r.seconds / total) * 100)}%`,
    name: `${r.zone}  ${r.range}`,
  }));
  return {
    title: { text: title, fontSize: 28, color: C.text, anchor: 'start' },
    width: 760,
    height: rows.length * 52,
    data: { values },
    encoding: {
      y: { field: 'name', type: 'nominal', sort: null, title: 'зона · діапазон', axis: { labelFontSize: 20, labelColor: C.text, labelLimit: 260 } },
    },
    layer: [
      {
        mark: { type: 'bar', height: 34, cornerRadiusEnd: 6 },
        encoding: {
          x: { field: 'pct', type: 'quantitative', title: 'частка часу у зоні', axis: { format: '.0%', tickCount: 4 }, scale: { domain: [0, Math.max(...values.map((v) => v.pct), 0.01) * 1.35] } },
          color: { field: 'zone', type: 'nominal', sort: null, scale: { range: colors }, legend: null },
        },
      },
      {
        mark: { type: 'text', align: 'left', dx: 10, fontSize: 19, color: C.text },
        encoding: { x: { field: 'pct', type: 'quantitative' }, text: { field: 'label' } },
      },
    ],
  };
};

export const zonesSpec = (hr: ZoneRow[], power: ZoneRow[] | null, subtitle: string, title = 'Час у зонах'): VlSpec =>
  ({
    title: { text: title, subtitle },
    vconcat: [...(hr.length ? [block('Пульс', hr, HR_ZONE_COLORS)] : []), ...(power ? [block('Потужність', power, POWER_ZONE_COLORS)] : [])],
    spacing: 50,
    resolve: { scale: { color: 'independent', x: 'independent', y: 'independent' } },
  }) as VlSpec;
