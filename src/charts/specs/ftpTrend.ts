import { C } from '../theme.js';
import type { VlSpec } from '../render.js';

export interface FtpRow { date: string; ftp: number; wkg: number | null }

export const ftpTrendSpec = (rows: FtpRow[], subtitle: string): VlSpec => ({
  title: { text: 'FTP і W/kg', subtitle },
  data: { values: rows },
  encoding: { x: { field: 'date', type: 'temporal', title: 'дата', axis: { format: '%m.%y', tickCount: { interval: 'month', step: 1 } } } },
  layer: [
    {
      encoding: { y: { field: 'ftp', type: 'quantitative', title: 'FTP, W (синя лінія)', scale: { zero: false, padding: 20 } } },
      layer: [
        { mark: { type: 'line', color: C.blue, strokeWidth: 4, interpolate: 'step-after', point: { size: 140, color: C.blue } } },
        { mark: { type: 'text', dy: -20, fontSize: 20, fontWeight: 700, color: C.text }, encoding: { text: { field: 'ftp' } } },
      ],
    },
    {
      mark: { type: 'line', color: C.green, strokeWidth: 3, strokeDash: [8, 6], point: { size: 100, color: C.green } },
      encoding: { y: { field: 'wkg', type: 'quantitative', title: 'W/kg (зелений пунктир)', scale: { zero: false, padding: 20 }, axis: { titleColor: C.green, format: '.2f' } } },
    },
  ],
  resolve: { scale: { y: 'independent' } },
});
