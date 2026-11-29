import { C } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface LoadBand { band: string; load: number; min: number; max: number; color: string }

export const LOAD_COLORS = { low: C.cyan, high: C.orange, anaerobic: C.purple };

export const loadFocusSpec = (bands: LoadBand[], subtitle: string, yTitle = 'навантаження за 4 тижні (сірий — цільовий діапазон)'): VlSpec => ({
  title: { text: 'Training Load Focus', subtitle },
  data: { values: bands },
  encoding: { x: { field: 'band', type: 'nominal', sort: null, title: 'тип навантаження', axis: { labelFontSize: 22, labelColor: C.text, labelAngle: 0, labelLimit: 300 } } },
  layer: [
    {
      mark: { type: 'bar', width: { band: 0.75 }, color: '#2b3037', cornerRadius: 6 },
      encoding: { y: { field: 'min', type: 'quantitative', title: yTitle }, y2: { field: 'max' } },
    },
    {
      mark: { type: 'bar', width: { band: 0.4 }, cornerRadiusEnd: 6 },
      encoding: { y: { field: 'load', type: 'quantitative' }, color: { field: 'color', type: 'nominal', scale: null } },
    },
    {
      mark: { type: 'text', dy: -16, fontSize: 24, fontWeight: 700, color: C.text },
      encoding: { y: { field: 'load', type: 'quantitative' }, text: { field: 'load', format: '.0f' } },
    },
  ],
});
