import type { AgentResult } from './claude/agent.js';
import type { ChartInfo, ReportImage } from './report.js';
import { renderPng } from './charts/render.js';
import { weekPlanSpec, type PlanDayRow } from './charts/specs/weekPlan.js';
import { pmcProjectionSpec } from './charts/specs/pmcProjection.js';
import { workoutProfilesSpec } from './charts/specs/workoutProfiles.js';
import { loadFocusSpec, LOAD_COLORS } from './charts/specs/loadFocus.js';
import { pmcSeries } from './claude/context.js';
import { projectPmc } from './metrics/pmc.js';
import { workoutZoneSeconds, workoutDurationS, estimateTss } from './zwo/builder.js';
import { repo } from './db/repo.js';

export const PLAN_CHART_INFO: Record<string, ChartInfo> = {
  week: {
    title: '🗓 План тижня',
    howTo: 'Стовпець — запланований TSS дня (над ним — тривалість), колір — тип: синій тренування в Zwift, помаранчевий — Zwift івент, зелений — outdoor, сірий — відпочинок. Назва сесії — всередині стовпця.',
  },
  projection: {
    title: '📈 Прогноз форми',
    howTo: 'Суцільні лінії — факт за останні 3 тижні, пунктир — прогноз, якщо виконаєш план (темніший фон). CTL (синя) — фітнес, ATL (фіолетова) — втома, TSB (помаранчева) — свіжість. Дивись, куди прийде TSB до кінця тижня: −10…−30 — продуктивно, нижче −30 — забагато.',
  },
  profiles: {
    title: '🧱 Профілі тренувань',
    howTo: 'Кожен рядок — одне .zwo тренування з архіву, як у Zwift: висота блоку — % від FTP, ширина — тривалість, колір — зона (сірий Z1 → фіолетовий Z7).',
  },
  plan_intensity: {
    title: '🎯 Розподіл інтенсивності',
    howTo: 'Частка запланованого часу в Zwift-тренуваннях на низькій (Z1–Z2), середній (Z3–Z4) і високій (Z5+) інтенсивності.',
  },
};
export const PLAN_CHART_NAMES = Object.keys(PLAN_CHART_INFO);

const KIND: Record<string, string> = { workout: 'тренування', event: 'Zwift івент', outdoor: 'outdoor', rest: 'відпочинок' };
const DOW = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const dow = (iso: string) => DOW[new Date(`${iso}T12:00:00Z`).getUTCDay()];

export async function buildPlanCharts(res: AgentResult): Promise<ReportImage[]> {
  const images: ReportImage[] = [];
  const workouts = res.outputs.workouts;
  // plan from submit_plan; fallback: derive from workouts only
  const plan = res.outputs.plan?.length
    ? res.outputs.plan
    : workouts.map((w) => ({ date: w.day, kind: 'workout' as const, title: w.workout.name, minutes: Math.round(workoutDurationS(w.workout) / 60), tss: estimateTss(w.workout) }));
  if (!plan.length) return images;
  const days = [...plan].sort((a, b) => a.date.localeCompare(b.date));
  const totalTss = Math.round(days.reduce((s, d) => s + d.tss, 0));
  const totalMin = days.reduce((s, d) => s + d.minutes, 0);

  // 1. week overview
  const rows: PlanDayRow[] = days.map((d) => ({ day: `${dow(d.date)} ${d.date.slice(8, 10)}.${d.date.slice(5, 7)}`, kind: KIND[d.kind], title: d.title, tss: Math.round(d.tss), minutes: d.minutes }));
  images.push({ name: 'week', png: await renderPng(weekPlanSpec(rows, `${days[0].date} – ${days.at(-1)!.date} · TSS ${totalTss} · ${Math.floor(totalMin / 60)}:${String(totalMin % 60).padStart(2, '0')} год`)) });

  // 2. PMC projection
  const hist = pmcSeries();
  const last = hist.at(-1);
  if (last) {
    const planned = new Map(days.map((d) => [d.date, d.tss]));
    const proj = projectPmc(last, planned, days.at(-1)!.date);
    const series = [...hist.slice(-21).map((p) => ({ ...p, planned: false })), ...proj.map((p) => ({ ...p, planned: true }))];
    const end = proj.at(-1);
    images.push({
      name: 'projection',
      png: await renderPng(pmcProjectionSpec(series, end ? `CTL ${last.ctl.toFixed(0)} → ${end.ctl.toFixed(0)} · TSB наприкінці тижня ${end.tsb.toFixed(0)}` : '')),
    });
  }

  // 3. workout profiles
  if (workouts.length) {
    const sorted = [...workouts].sort((a, b) => a.day.localeCompare(b.day)).map((w) => ({ ...w, day: `${dow(w.day)} ${w.day.slice(8, 10)}.${w.day.slice(5, 7)}` }));
    images.push({ name: 'profiles', png: await renderPng(workoutProfilesSpec(sorted, repo.getProfile().ftp)) });

    // 4. intensity split
    const z = workouts.reduce((acc, w) => workoutZoneSeconds(w.workout).map((s, i) => acc[i] + s), Array(7).fill(0) as number[]);
    const total = z.reduce((a, b) => a + b, 0) || 1;
    const pct = (a: number, b: number) => Math.round((z.slice(a, b).reduce((x, y) => x + y, 0) / total) * 100);
    images.push({
      name: 'plan_intensity',
      png: await renderPng(loadFocusSpec([
        { band: 'Z1–Z2 (низька)', load: pct(0, 2), min: 0, max: 0, color: LOAD_COLORS.low },
        { band: 'Z3–Z4 (середня)', load: pct(2, 4), min: 0, max: 0, color: LOAD_COLORS.high },
        { band: 'Z5+ (висока)', load: pct(4, 7), min: 0, max: 0, color: LOAD_COLORS.anaerobic },
      ], `${workouts.length} тренувань у Zwift`, '% запланованого часу')),
    });
  }
  return images;
}
