import { C } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface CurvePoint { seconds: number; watts: number; series: string }

const fmt = (s: number) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${s / 3600}h`);

export const powerCurveSpec = (points: CurvePoint[], subtitle: string, weight?: number): VlSpec => ({
  title: { text: 'Power curve', subtitle },
  data: { values: points.map((p) => ({ ...p, label: fmt(p.seconds), wkg: weight ? +(p.watts / weight).toFixed(2) : null })) },
  layer: [
    {
      mark: { type: 'line', strokeWidth: 4, interpolate: 'monotone', point: { size: 140 } },
      encoding: {
        x: {
          field: 'seconds', type: 'quantitative', scale: { type: 'log', domain: [5, 3600] }, title: 'тривалість зусилля (логарифмічна шкала)',
          axis: { values: [5, 15, 30, 60, 120, 300, 600, 1200, 3600], labelExpr: "datum.value < 60 ? datum.value + 's' : datum.value < 3600 ? datum.value/60 + 'm' : '60m'" },
        },
        y: { field: 'watts', type: 'quantitative', title: 'найкраща середня потужність, W' },
        color: { field: 'series', type: 'nominal', title: null, scale: { domain: [...new Set(points.map((p) => p.series))], range: [C.orange, C.blue, C.muted] }, legend: { labelLimit: 400 } },
      },
    },
    {
      transform: [{ filter: `datum.series == '${points[0]?.series ?? ''}'` }],
      mark: { type: 'text', dx: 14, dy: -16, align: 'left', fontSize: 19, fontWeight: 600, color: C.orange },
      encoding: {
        x: { field: 'seconds', type: 'quantitative', scale: { type: 'log' } },
        y: { field: 'watts', type: 'quantitative' },
        text: { field: 'watts', format: '.0f' },
      },
    },
  ],
});
