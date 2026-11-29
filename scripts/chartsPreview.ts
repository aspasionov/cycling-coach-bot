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
import { timelineSpec } from '../src/charts/specs/timeline.js';
import { compareSpec } from '../src/charts/specs/compare.js';
import { weekPlanSpec } from '../src/charts/specs/weekPlan.js';
import { pmcProjectionSpec } from '../src/charts/specs/pmcProjection.js';
import { workoutProfilesSpec } from '../src/charts/specs/workoutProfiles.js';
import { projectPmc } from '../src/metrics/pmc.js';

mkdirSync('out', { recursive: true });
const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const tss = new Map<string, number>();
for (let i = 0; i < 90; i++) {
  const d = new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10);
  if (i % 7 !== 0) tss.set(d, 30 + ((i * 37) % 70));
}
const pmc = buildPmc(tss, '2026-11-29');

const timeline = Array.from({ length: 300 }, (_, i) => {
  const min = i * 0.1;
  const attack = (min > 8 && min < 9.5) || (min > 26 && min < 28.5);
  return { min, power: Math.round(240 + 25 * Math.sin(i / 9) + (attack ? 160 : 0)), hr: Math.round(150 + min * 0.6 + (attack ? 12 : 0)), cadence: Math.round(90 + 4 * Math.sin(i / 5)) };
});

const ss = { name: 'Sweet Spot 3x12', steps: [
  { type: 'warmup' as const, duration: 600, powerLow: 0.45, powerHigh: 0.75 },
  { type: 'intervals' as const, repeat: 3, onDuration: 720, offDuration: 300, onPower: 0.9, offPower: 0.55 },
  { type: 'cooldown' as const, duration: 300, powerLow: 0.65, powerHigh: 0.4 },
] };
const vo2 = { name: 'VO2max 5x3', steps: [
  { type: 'warmup' as const, duration: 600, powerLow: 0.45, powerHigh: 0.8 },
  { type: 'intervals' as const, repeat: 5, onDuration: 180, offDuration: 180, onPower: 1.15, offPower: 0.5 },
  { type: 'steady' as const, duration: 900, power: 0.65 },
  { type: 'cooldown' as const, duration: 300, powerLow: 0.6, powerHigh: 0.4 },
] };
const z2 = { name: 'Z2 Endurance 75', steps: [{ type: 'warmup' as const, duration: 300, powerLow: 0.45, powerHigh: 0.65 }, { type: 'steady' as const, duration: 3900, power: 0.68 }, { type: 'cooldown' as const, duration: 300, powerLow: 0.6, powerHigh: 0.45 }] };
const lastPmc = pmc.at(-1)!;
const planned = new Map([['2026-12-01', 75], ['2026-12-02', 0], ['2026-12-03', 85], ['2026-12-04', 40], ['2026-12-05', 0], ['2026-12-06', 70], ['2026-12-07', 90]]);
const proj = projectPmc(lastPmc, planned, '2026-12-07');

const charts = {
  week: weekPlanSpec(
    [['Пн 01.12', 'тренування', 'Sweet Spot 3x12', 75, 61], ['Вт 02.12', 'відпочинок', 'Відпочинок', 0, 0], ['Ср 03.12', 'тренування', 'VO2max 5x3', 85, 60], ['Чт 04.12', 'тренування', 'Recovery spin', 40, 45], ['Пт 05.12', 'відпочинок', 'Відпочинок', 0, 0], ['Сб 06.12', 'Zwift івент', 'ZRacing Stage 4 (C)', 70, 40], ['Нд 07.12', 'тренування', 'Z2 Endurance 75', 90, 75]]
      .map(([day, kind, title, tss, minutes]) => ({ day: day as string, kind: kind as string, title: title as string, tss: tss as number, minutes: minutes as number })),
    '2026-12-01 – 2026-12-07 · TSS 360 · 4:41 год',
  ),
  projection: pmcProjectionSpec([...pmc.slice(-21).map((p) => ({ ...p, planned: false })), ...proj.map((p) => ({ ...p, planned: true }))], 'CTL 50 → 51 · TSB наприкінці тижня −4'),
  workout_profile: workoutProfilesSpec([{ day: 'Сьогодні', workout: vo2 }], 205),
  workout_zones: zonesSpec([], ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7'].map((zone, i) => ({ zone, range: ['<113', '113–153', '154–184', '185–214', '215–245', '246–307', '308+'][i] + ' W', seconds: [840, 1560, 120, 0, 900, 0, 0][i] })), '60 хв · ~68 TSS · FTP 205 W', 'Час у зонах потужності'),
  workout_impact: pmcProjectionSpec([...pmc.slice(-15, -1).map((p) => ({ ...p, planned: false })), ...projectPmc(pmc.at(-2)!, new Map([[pmc.at(-1)!.date, 68]]), '2026-11-30').map((p) => ({ ...p, planned: true }))], 'зараз TSB −14 → завтра −17 · CTL 50', 'Вплив на форму', 'дата (темніший фон — сьогодні з цим тренуванням і завтра)'),
  profiles: workoutProfilesSpec([{ day: 'Пн 01.12', workout: ss }, { day: 'Ср 03.12', workout: vo2 }, { day: 'Нд 07.12', workout: z2 }], 205),
  timeline: timelineSpec(timeline, 'Zwift - Race: Stage 3 - ZRacing - Seafoam Circuit (C)', 205, 181),
  compare: compareSpec(
    ['10.11', '13.11', '15.11', '18.11', '20.11', '22.11', '25.11', '27.11', '28.11', '29.11'].map((label, i) => ({ label, np: [180, 205, 150, 230, 175, 240, 160, 150, 170, 262][i], ef: [1.32, 1.38, 1.22, 1.42, 1.3, 1.45, 1.25, 1.07, 1.25, 1.6][i], current: i === 9 })),
    'останні 10 заїздів з потужністю',
  ),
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
