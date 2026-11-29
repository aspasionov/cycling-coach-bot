/** Renders every chart from fixture data into out/ for visual review. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { renderPng } from '../src/charts/render.js';
import { volumeSpec } from '../src/charts/specs/volume.js';
import { pmcSpec } from '../src/charts/specs/pmc.js';
import { powerCurveSpec } from '../src/charts/specs/powerCurve.js';
import { zonesSpec } from '../src/charts/specs/zones.js';
import { loadFocusSpec, LOAD_COLORS } from '../src/charts/specs/loadFocus.js';
import { ftpTrendSpec } from '../src/charts/specs/ftpTrend.js';
import { buildPmc } from '../src/metrics/pmc.js';

mkdirSync('out', { recursive: true });
const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const tss = new Map<string, number>();
for (let i = 0; i < 90; i++) {
  const d = new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10);
  if (i % 7 !== 0) tss.set(d, 30 + ((i * 37) % 70));
}
const pmc = buildPmc(tss, '2026-11-29');

const charts = {
  volume: volumeSpec(days.map((label, i) => ({ label, km: [0, 32, 16, 45, 0, 18, 60][i], hours: 1, elevation: [0, 220, 77, 410, 0, 109, 640][i] })), 'Обсяг', '23–29 листопада · 171 км · 6:12 год'),
  pmc: pmcSpec(pmc.slice(-42), 'останні 6 тижнів · CTL 48 · TSB −6'),
  powerCurve: powerCurveSpec(
    [5, 15, 30, 60, 300, 600, 1200, 3600].flatMap((s, i) => [
      { seconds: s, watts: [664, 540, 450, 360, 260, 235, 215, 190][i], series: 'Цей місяць' },
      { seconds: s, watts: [700, 560, 470, 370, 270, 240, 222, 196][i], series: 'Найкраще за 90 днів' },
    ]),
    'листопад vs 90 днів',
    72,
  ),
  zones: zonesSpec(
    [['Z1', '91–108'], ['Z2', '109–126'], ['Z3', '127–144'], ['Z4', '145–162'], ['Z5', '163–181']].map(([zone, range], i) => ({ zone, range: `${range} bpm`, seconds: [1200, 9000, 4200, 3100, 900][i] })),
    ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7'].map((zone, i) => ({ zone, range: ['<110', '110–149', '150–179', '180–209', '210–239', '240–299', '300+'][i] + ' W', seconds: [2000, 8000, 3500, 2800, 1100, 600, 300][i] })),
    'тиждень · пульс CYCLING профіль, max 181',
  ),
  loadFocus: loadFocusSpec(
    [
      { band: 'Low aerobic', load: 420, min: 300, max: 600, color: LOAD_COLORS.low },
      { band: 'High aerobic', load: 380, min: 400, max: 700, color: LOAD_COLORS.high },
      { band: 'Anaerobic', load: 210, min: 100, max: 250, color: LOAD_COLORS.anaerobic },
    ],
    'Garmin: AEROBIC_HIGH_SHORTAGE',
  ),
  ftpTrend: ftpTrendSpec(
    [['2026-06-01', 185], ['2026-08-10', 192], ['2026-10-01', 198], ['2026-11-20', 205]].map(([date, ftp]) => ({ date: date as string, ftp: ftp as number, wkg: +((ftp as number) / 72).toFixed(2) })),
    'зараз 205 W · 2.85 W/kg',
  ),
};

for (const [name, spec] of Object.entries(charts)) {
  writeFileSync(`out/${name}.png`, await renderPng(spec));
  console.log(`out/${name}.png`);
}
