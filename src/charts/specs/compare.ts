import { C } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface CompareRow { label: string; np: number | null; ef: number | null; current: boolean }

/** NP bars + Efficiency Factor (NP / avg HR) line for recent rides; current ride highlighted. */
export const compareSpec = (rows: CompareRow[], subtitle: string): VlSpec => ({
  title: { text: 'Порівняння з попередніми заїздами', subtitle },
  data: { values: rows.map((r) => ({ ...r, kind: r.current ? 'цей заїзд' : 'попередні' })) },
  encoding: { x: { field: 'label', type: 'ordinal', sort: null, title: 'дата заїзду', axis: { labelAngle: -40 } } },
  layer: [
    {
      encoding: { y: { field: 'np', type: 'quantitative', title: 'NP, W (стовпці)', axis: { titleColor: C.blue } } },
      layer: [
        {
          mark: { type: 'bar', width: { band: 0.6 } },
          encoding: {
            color: { field: 'kind', type: 'nominal', title: null, scale: { domain: ['попередні', 'цей заїзд'], range: ['#3b6f96', C.orange] }, legend: { labelLimit: 300 } },
          },
        },
        { mark: { type: 'text', dy: -12, fontSize: 17, color: C.text }, encoding: { text: { field: 'np', format: '.0f' } } },
      ],
    },
    {
      mark: { type: 'line', color: C.green, strokeWidth: 4, point: { size: 130, color: C.green } },
      encoding: { y: { field: 'ef', type: 'quantitative', title: 'ефективність NP/пульс (лінія)', scale: { zero: false }, axis: { titleColor: C.green, format: '.2f' } } },
    },
  ],
  resolve: { scale: { y: 'independent' } },
});
