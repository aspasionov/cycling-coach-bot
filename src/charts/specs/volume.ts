import { C } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface VolumeRow { label: string; km: number; hours: number; elevation: number }

export const volumeSpec = (rows: VolumeRow[], title: string, subtitle: string, xTitle = 'день'): VlSpec => ({
  title: { text: title, subtitle },
  data: { values: rows },
  encoding: { x: { field: 'label', type: 'ordinal', sort: null, title: xTitle, axis: { labelAngle: rows.length > 8 ? -45 : 0 } } },
  layer: [
    {
      encoding: { y: { field: 'km', type: 'quantitative', title: 'дистанція, км (стовпці)', axis: { titleColor: C.blue } } },
      layer: [
        { mark: { type: 'bar', color: C.blue, width: { band: 0.6 } } },
        { mark: { type: 'text', dy: -14, color: C.text, fontSize: 18 }, encoding: { text: { field: 'km', format: '.0f' } } },
      ],
    },
    {
      mark: { type: 'line', color: C.orange, strokeWidth: 4, point: { color: C.orange, size: 120 } },
      encoding: { y: { field: 'elevation', type: 'quantitative', title: 'набір висоти, м (лінія)', axis: { titleColor: C.orange } } },
    },
  ],
  resolve: { scale: { y: 'independent' } },
});
