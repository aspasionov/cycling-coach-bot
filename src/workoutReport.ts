import type { AgentResult } from './claude/agent.js';
import type { ChartInfo, ReportImage } from './report.js';
import { renderPng } from './charts/render.js';
import { workoutProfilesSpec } from './charts/specs/workoutProfiles.js';
import { zonesSpec } from './charts/specs/zones.js';
import { pmcProjectionSpec } from './charts/specs/pmcProjection.js';
import { pmcSeries } from './claude/context.js';
import { powerZones, projectPmc } from './metrics/pmc.js';
import { estimateTss, workoutDurationS, workoutZoneSeconds } from './zwo/builder.js';
import { repo } from './db/repo.js';

export const WORKOUT_CHART_INFO: Record<string, ChartInfo> = {
  workout_profile: {
    title: '🧱 Профіль тренування',
    howTo: 'Як у Zwift: висота блоку — потужність у % від FTP (над основними блоками — вати), ширина — тривалість, колір — зона (сірий Z1, синій Z2, зелений Z3, жовтий Z4, помаранчевий Z5, червоний Z6, фіолетовий Z7). Скоси на початку й у кінці — розминка і заминка.',
  },
  workout_zones: {
    title: '🎯 Час у зонах потужності',
    howTo: 'Скільки хвилин тренування припадає на кожну зону (межі у ватах від твого FTP). Показує, яку систему тренує сесія: Z2 — аеробна база, Z3–Z4 — темп і поріг, Z5+ — VO2max та анаеробна.',
  },
  workout_impact: {
    title: '📈 Вплив на форму',
    howTo: 'Суцільні лінії — факт CTL/ATL/TSB за 2 тижні. Пунктир на темному фоні — сьогодні з цим тренуванням (світлий стовпець — його TSS) і завтрашня форма. TSB трохи впаде — це нормально для робочого дня; нижче −30 — забагато.',
  },
};
export const WORKOUT_CHART_NAMES = Object.keys(WORKOUT_CHART_INFO);

export async function buildWorkoutCharts(res: AgentResult): Promise<ReportImage[]> {
  const item = res.outputs.workouts[0];
  if (!item) return [];
  const ftp = repo.getProfile().ftp;
  const images: ReportImage[] = [];
  const minutes = Math.round(workoutDurationS(item.workout) / 60);
  const tss = estimateTss(item.workout);

  images.push({ name: 'workout_profile', png: await renderPng(workoutProfilesSpec([{ day: item.day, workout: item.workout }], ftp)) });

  const secs = workoutZoneSeconds(item.workout);
  const rows = (ftp ? powerZones(ftp) : powerZones(100)).map((z, i) => ({
    zone: `Z${z.n}`,
    range: ftp ? (z.hiW == null ? `${z.loW}+ W` : `${z.loW}–${z.hiW} W`) : z.hiW == null ? `${z.loW}%+` : `${z.loW}–${z.hiW}%`,
    seconds: secs[i],
  }));
  images.push({ name: 'workout_zones', png: await renderPng(zonesSpec([], rows, `${minutes} хв · ~${tss} TSS${ftp ? ` · FTP ${ftp} W` : ''}`, 'Час у зонах потужності')) });

  const hist = pmcSeries();
  const last = hist.at(-1);
  if (last) {
    // today's planned TSS goes on top of whatever was already done today
    const base = hist.length > 1 ? hist.at(-2)! : { ...last, ctl: 0, atl: 0, tsb: 0, tss: 0 };
    const today = new Map([[last.date, last.tss + tss]]);
    const tomorrow = (() => { const d = new Date(`${last.date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
    const proj = projectPmc(base, today, tomorrow); // tomorrow's point shows TSB after this workout
    const series = [...hist.slice(-15, -1).map((p) => ({ ...p, planned: false })), ...proj.map((p) => ({ ...p, planned: true }))];
    const end = proj.at(-1)!;
    images.push({
      name: 'workout_impact',
      png: await renderPng(pmcProjectionSpec(series, `зараз TSB ${last.tsb.toFixed(0)} → завтра ${end.tsb.toFixed(0)} · CTL ${end.ctl.toFixed(0)}`, 'Вплив на форму', 'дата (темніший фон — сьогодні з цим тренуванням і завтра)')),
    });
  }
  return images;
}
