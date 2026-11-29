import { C } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface ProjRow { date: string; ctl: number; atl: number; tsb: number; tss: number; planned: boolean }

export const pmcProjectionSpec = (rows: ProjRow[], subtitle: string, title = 'Прогноз форми', xTitle = 'дата (темніший фон — запланований тиждень)'): VlSpec => {
  const lines = rows.flatMap((r) => [
    { date: r.date, metric: 'Fitness (CTL)', v: +r.ctl.toFixed(1), part: r.planned ? 'прогноз' : 'факт' },
    { date: r.date, metric: 'Fatigue (ATL)', v: +r.atl.toFixed(1), part: r.planned ? 'прогноз' : 'факт' },
    { date: r.date, metric: 'Form (TSB)', v: +r.tsb.toFixed(1), part: r.planned ? 'прогноз' : 'факт' },
  ]);
  // duplicate the boundary point into "прогноз" so dashed lines connect
  const firstPlanned = rows.findIndex((r) => r.planned);
  if (firstPlanned > 0) {
    const b = rows[firstPlanned - 1];
    for (const [metric, v] of [['Fitness (CTL)', b.ctl], ['Fatigue (ATL)', b.atl], ['Form (TSB)', b.tsb]] as const) lines.push({ date: b.date, metric, v: +v.toFixed(1), part: 'прогноз' });
  }
  const start = rows[firstPlanned]?.date;
  // bars are centred on each date (UTC midnight) → shade from half a day before the first planned day to half a day after the last
  const half = 12 * 3600_000;
  const shadeFrom = start ? new Date(Date.parse(`${start}T00:00:00Z`) - half).toISOString() : undefined;
  const shadeTo = new Date(Date.parse(`${rows.at(-1)!.date}T00:00:00Z`) + half).toISOString();
  return {
    title: { text: title, subtitle },
    layer: [
      ...(start ? [{
        data: { values: [{ from: shadeFrom, to: shadeTo }] },
        mark: { type: 'rect', color: '#1d2733' },
        encoding: { x: { field: 'from', type: 'temporal' }, x2: { field: 'to' } },
      }] : []),
      {
        data: { values: rows },
        mark: { type: 'bar', opacity: 0.9, width: 14 },
        encoding: {
          x: { field: 'date', type: 'temporal', title: xTitle, axis: { format: '%d.%m', tickCount: 10 } },
          y: { field: 'tss', type: 'quantitative', title: 'TSS за день (стовпці)' },
          color: { condition: { test: 'datum.planned', value: '#4f6b8a' }, value: '#3a3f47' },
        },
      },
      {
        layer: [
          {
            data: { values: lines },
            mark: { type: 'line', strokeWidth: 4, interpolate: 'monotone' },
            encoding: {
              x: { field: 'date', type: 'temporal' },
              y: { field: 'v', type: 'quantitative', title: 'CTL / ATL / TSB (лінії, пунктир — прогноз)' },
              color: { field: 'metric', type: 'nominal', title: null, scale: { domain: ['Fitness (CTL)', 'Fatigue (ATL)', 'Form (TSB)'], range: [C.blue, C.purple, C.orange] }, legend: { labelLimit: 400 } },
              strokeDash: { field: 'part', type: 'nominal', scale: { domain: ['факт', 'прогноз'], range: [[1, 0], [10, 7]] }, legend: null },
              detail: { field: 'part' },
            },
          },
          { mark: { type: 'rule', color: C.muted, strokeDash: [6, 6] }, encoding: { y: { datum: 0, type: 'quantitative' } } },
        ],
      },
    ],
    resolve: { scale: { y: 'independent' } },
  } as VlSpec;
};
