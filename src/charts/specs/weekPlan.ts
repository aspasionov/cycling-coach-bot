import { C } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface PlanDayRow { day: string; kind: string; title: string; tss: number; minutes: number }

export const KIND_COLORS: Record<string, string> = {
  'тренування': C.blue,
  'Zwift івент': C.orange,
  'outdoor': C.green,
  'відпочинок': '#4a4f57',
};

export const weekPlanSpec = (rows: PlanDayRow[], subtitle: string): VlSpec => {
  const maxTss = Math.max(50, ...rows.map((r) => r.tss));
  return {
  title: { text: 'План тижня', subtitle },
  data: { values: rows.map((r) => ({ ...r, label: r.kind === 'відпочинок' ? 'відпочинок' : `${r.minutes} хв`, short: r.title.length > 22 ? r.title.slice(0, 21) + '…' : r.title })) },
  encoding: { x: { field: 'day', type: 'ordinal', sort: null, title: 'день тижня', axis: { labelFontSize: 21, labelColor: C.text, labelAngle: 0 } } },
  layer: [
    {
      mark: { type: 'bar', width: { band: 0.7 }, cornerRadiusEnd: 6 },
      encoding: {
        y: { field: 'tss', type: 'quantitative', title: 'запланований TSS', scale: { domain: [0, maxTss * 1.25] } },
        color: { field: 'kind', type: 'nominal', title: null, scale: { domain: Object.keys(KIND_COLORS), range: Object.values(KIND_COLORS) }, legend: { labelLimit: 300 } },
      },
    },
    { transform: [{ filter: 'datum.tss > 0' }], mark: { type: 'text', dy: -16, fontSize: 20, fontWeight: 700, color: C.text }, encoding: { y: { field: 'tss', type: 'quantitative' }, text: { field: 'tss', format: '.0f' } } },
    { transform: [{ filter: 'datum.tss > 0' }], mark: { type: 'text', dy: -40, fontSize: 16, color: C.muted }, encoding: { y: { field: 'tss', type: 'quantitative' }, text: { field: 'label' } } },
    { mark: { type: 'text', angle: 270, align: 'left', dx: 0, baseline: 'middle', fontSize: 17, color: C.text, y: 'height', yOffset: -12 }, encoding: { text: { field: 'short' } } },
  ],
  } as VlSpec;
};
