import { C, POWER_ZONE_COLORS } from '../theme.js';
import type { VlSpec } from '../render.js';
import { workoutBlocks, type ZwoWorkout } from '../../zwo/builder.js';

const ZONE_BOUNDS = [0.55, 0.75, 0.9, 1.05, 1.2, 1.5];
const zoneOf = (p: number) => {
  const i = ZONE_BOUNDS.findIndex((b) => p < b);
  return `Z${(i === -1 ? 6 : i) + 1}`;
};

/** Zwift-style block profile of each workout (power in % FTP), one row per workout. */
export const workoutProfilesSpec = (items: { day: string; workout: ZwoWorkout }[], ftp?: number): VlSpec => {
  const single = items.length === 1;
  const rows = items.slice(0, 7).map(({ day, workout }) => {
    const blocks = workoutBlocks(workout).flatMap((b) => {
      // ramps → 20 s steps so colour follows the zone
      if (b.from === b.to) return [{ ...b, p: b.from }];
      const out = [];
      for (let t = b.start; t < b.end; t += 20) {
        const e = Math.min(b.end, t + 20);
        out.push({ start: t, end: e, from: b.from, to: b.to, p: b.from + ((b.to - b.from) * ((t + e) / 2 - b.start)) / (b.end - b.start) });
      }
      return out;
    });
    const total = blocks.at(-1)?.end ?? 0;
    return {
      width: 900,
      height: single ? 560 : 110,
      title: { text: `${day} · ${workout.name} · ${Math.round(total / 60)} хв`, fontSize: 22, color: C.text, anchor: 'start' },
      data: { values: blocks.map((b) => ({ x0: b.start / 60, x1: b.end / 60, xm: (b.start + b.end) / 120, dur: b.end - b.start, ramp: b.from !== b.to, base: 0, p: +(b.p * 100).toFixed(0), zone: zoneOf(b.p), label: ftp ? `${Math.round(b.p * ftp)} W` : `${Math.round(b.p * 100)}%` })) },
      layer: [{
      mark: { type: 'rect' },
      encoding: {
        x: { field: 'x0', type: 'quantitative', title: single ? 'час, хв' : null, scale: { domain: [0, Math.max(total / 60, 1)] }, axis: { tickMinStep: 5, labelExpr: "datum.value + ' хв'" } },
        x2: { field: 'x1' },
        y: { field: 'base', type: 'quantitative', scale: { domain: [0, 160] }, title: '% FTP', axis: { values: [50, 100, 150] } },
        y2: { field: 'p' },
        color: { field: 'zone', type: 'nominal', scale: { domain: ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7'], range: POWER_ZONE_COLORS }, legend: null },
      },
      },
      ...(single
        ? [{
            transform: [{ filter: `!datum.ramp && ((datum.p >= 75 && datum.dur >= ${Math.max(60, Math.round(total / 40))}) || datum.dur >= ${Math.round(total / 8)})` }],
            mark: { type: 'text', dy: -14, fontSize: 18, fontWeight: 700, color: C.text },
            encoding: { x: { field: 'xm', type: 'quantitative' }, y: { field: 'p', type: 'quantitative' }, text: { field: 'label' } },
          }]
        : []),
      ],
    };
  });
  return {
    title: { text: items.length === 1 ? 'Профіль тренування' : 'Профілі тренувань', subtitle: `висота блоку — % FTP${ftp ? ` (100% = ${ftp} W)` : ''}, колір — зона потужності, ширина — час` },
    vconcat: rows,
    spacing: 28,
    resolve: { scale: { x: 'independent' } },
  } as VlSpec;
};
