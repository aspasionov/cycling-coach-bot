import { callGarmin } from './mcpClient.js';
import type { GarminActivity, GarminActivityListItem, GarminHrZoneProfile, GarminZone } from './types.js';
import { isCycling } from './types.js';
import { repo, type Activity } from '../db/repo.js';
import { computeHrTss, computeTss, ftpFromPowerZones } from '../metrics/pmc.js';
import { db } from '../db/index.js';

const zonesToSeconds = (z: GarminZone[] | unknown) =>
  Array.isArray(z) ? JSON.stringify((z as GarminZone[]).sort((a, b) => a.zoneNumber - b.zoneNumber).map((x) => x.secsInZone)) : null;

async function safe<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    console.warn('[sync]', (e as Error).message);
    return null;
  }
}

/** Fetch details for one activity and store it. Returns stored row. */
export async function syncActivity(id: number): Promise<Activity> {
  const a = await callGarmin<GarminActivity>('get_activity', { activity_id: id });
  const cycling = isCycling(a.type);
  const [pz, hz] = await Promise.all([
    cycling && a.avg_power_watts ? safe(callGarmin<GarminZone[]>('get_activity_power_in_timezones', { activity_id: id })) : null,
    safe(callGarmin<GarminZone[]>('get_activity_hr_in_timezones', { activity_id: id })),
  ]);

  const profile = repo.getProfile();
  let ftp = profile.ftp;
  if (!ftp && Array.isArray(pz)) {
    ftp = ftpFromPowerZones(pz);
    if (ftp) repo.updateProfile({ ftp });
  }

  const duration = a.moving_duration_seconds ?? a.duration_seconds ?? 0;
  let tss = a.training_stress_score ?? null;
  let intensity = a.intensity_factor ?? null;
  if (tss == null && a.normalized_power_watts && ftp) {
    const r = computeTss(duration, a.normalized_power_watts, ftp);
    tss = r.tss;
    intensity = r.if;
  } else if (tss == null && a.avg_hr_bpm) {
    const lthr = profile.lthr ?? (profile.maxHr ? profile.maxHr * 0.89 : undefined);
    if (lthr) tss = computeHrTss(duration, a.avg_hr_bpm, lthr);
  }

  const row: Omit<Activity, 'analyzed'> = {
    id: a.id,
    start_time: a.start_time_local.replace(/\.\d+$/, ''),
    type: a.type,
    name: a.name,
    distance_m: a.distance_meters ?? null,
    duration_s: duration,
    elevation_m: a.elevation_gain_meters ?? null,
    avg_power: a.avg_power_watts ?? null,
    np: a.normalized_power_watts ?? null,
    max_power: a.max_power_watts ?? null,
    tss: tss != null ? Math.round(tss * 10) / 10 : null,
    intensity_factor: intensity != null ? Math.round(intensity * 100) / 100 : null,
    avg_hr: a.avg_hr_bpm ?? null,
    max_hr: a.max_hr_bpm ?? null,
    avg_cadence: a.avg_bike_cadence_rpm ?? a.avg_cadence_rpm ?? null,
    calories: a.calories ?? null,
    power_curve: null,
    power_zones_s: zonesToSeconds(pz),
    hr_zones_s: zonesToSeconds(hz),
    raw: JSON.stringify(a),
  };
  repo.upsertActivity(row);
  return db.prepare('SELECT * FROM activities WHERE id = ?').get(id) as Activity;
}

/** Pull newest activities; store unseen ones. Returns newly stored rows (oldest first). */
export async function syncRecent(limit = 20): Promise<Activity[]> {
  const res = await callGarmin<{ activities: GarminActivityListItem[] }>('get_activities', { start: 0, limit });
  const fresh = res.activities.filter((a) => !repo.hasActivity(a.id)).reverse();
  const out: Activity[] = [];
  for (const a of fresh) out.push(await syncActivity(a.id));
  return out;
}

/** Initial backfill: pages through history (default ~200 activities). */
export async function backfill(max = 200): Promise<number> {
  let start = 0;
  let count = 0;
  while (start < max) {
    const res = await callGarmin<{ activities: GarminActivityListItem[]; has_more: boolean }>('get_activities', { start, limit: 50 });
    for (const a of res.activities) {
      if (!repo.hasActivity(a.id)) {
        await syncActivity(a.id);
        repo.markAnalyzed(a.id); // history: never auto-analyze
        count++;
      }
    }
    if (!res.has_more) break;
    start += 50;
  }
  return count;
}

export async function getHrZoneProfile(): Promise<GarminHrZoneProfile | null> {
  const all = await safe(callGarmin<GarminHrZoneProfile[]>('get_heart_rate_zones'));
  if (!Array.isArray(all)) return null;
  const p = all.find((z) => z.sport === 'CYCLING') ?? all.find((z) => z.sport === 'DEFAULT') ?? all[0] ?? null;
  if (p) repo.updateProfile({ maxHr: p.maxHeartRateUsed, lthr: p.lactateThresholdHeartRateUsed ?? undefined });
  return p;
}
