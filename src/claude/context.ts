import { repo } from '../db/repo.js';
import { buildPmc } from '../metrics/pmc.js';
import { config } from '../config.js';

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: config.TZ });

export function pmcSeries() {
  const daily = new Map<string, number>();
  for (const a of repo.allActivities()) {
    const d = a.start_time.slice(0, 10);
    daily.set(d, (daily.get(d) ?? 0) + (a.tss ?? 0));
  }
  return buildPmc(daily, today());
}

/** Compact athlete snapshot injected into every prompt. */
export function athleteContext() {
  const pmc = pmcSeries();
  const weekly = [];
  for (let w = 5; w >= 0; w--) {
    const slice = pmc.slice(Math.max(0, pmc.length - (w + 1) * 7), pmc.length - w * 7);
    if (!slice.length) continue;
    weekly.push({
      week_ending: slice.at(-1)!.date,
      tss: Math.round(slice.reduce((s, p) => s + p.tss, 0)),
      ctl: +slice.at(-1)!.ctl.toFixed(1),
      atl: +slice.at(-1)!.atl.toFixed(1),
      tsb: +slice.at(-1)!.tsb.toFixed(1),
    });
  }
  return {
    today: today(),
    timezone: config.TZ,
    profile: repo.getProfile(),
    settings: repo.getSettings(),
    goals: repo.activeGoals(),
    pmc_last_6_weeks: weekly,
    recent_activities: repo.latestActivities(7).map((a) => ({
      id: a.id, date: a.start_time, name: a.name, type: a.type,
      km: a.distance_m ? +(a.distance_m / 1000).toFixed(1) : null,
      min: a.duration_s ? Math.round(a.duration_s / 60) : null,
      np: a.np, avg_power: a.avg_power, tss: a.tss, if: a.intensity_factor, avg_hr: a.avg_hr, max_hr: a.max_hr,
    })),
    coach_notes: repo.recentNotes(8).reverse(),
  };
}
