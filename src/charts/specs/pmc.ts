import { C } from '../theme.js';
import type { VlSpec } from '../render.js';
import type { PmcPoint } from '../../metrics/pmc.js';

export const pmcSpec = (points: PmcPoint[], subtitle: string): VlSpec => {
  const lines = points.flatMap((p) => [
    { date: p.date, metric: 'Fitness (CTL)', v: +p.ctl.toFixed(1) },
    { date: p.date, metric: 'Fatigue (ATL)', v: +p.atl.toFixed(1) },
    { date: p.date, metric: 'Form (TSB)', v: +p.tsb.toFixed(1) },
  ]);
  return {
    title: { text: 'Performance Management', subtitle },
    layer: [
      {
        data: { values: points.map((p) => ({ date: p.date, tss: Math.round(p.tss) })) },
        mark: { type: 'bar', color: '#3a3f47', opacity: 0.9, width: Math.max(4, Math.floor(820 / Math.max(points.length, 1)) - 4) },
        encoding: {
          x: { field: 'date', type: 'temporal', title: 'дата', axis: { format: '%d.%m', tickCount: 8 } },
          y: { field: 'tss', type: 'quantitative', title: 'TSS за день (сірі стовпці)' },
        },
      },
      {
        layer: [
          {
            data: { values: lines },
            mark: { type: 'line', strokeWidth: 4, interpolate: 'monotone' },
            encoding: {
              x: { field: 'date', type: 'temporal' },
              y: { field: 'v', type: 'quantitative', title: 'CTL / ATL / TSB (лінії)' },
              color: {
                field: 'metric', type: 'nominal', title: null,
                scale: { domain: ['Fitness (CTL)', 'Fatigue (ATL)', 'Form (TSB)'], range: [C.blue, C.purple, C.orange] },
                legend: { labelLimit: 400 },
              },
            },
          },
          {
            mark: { type: 'rule', color: C.muted, strokeDash: [6, 6] },
            encoding: { y: { datum: 0, type: 'quantitative' } },
          },
        ],
      },
    ],
    resolve: { scale: { y: 'independent' } },
  } as VlSpec;
};
