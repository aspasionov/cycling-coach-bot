import { repo, type Activity } from '../db/repo.js';
import { callGarmin } from '../garmin/mcpClient.js';
import { getHrZoneProfile } from '../garmin/sync.js';
import { isCycling } from '../garmin/types.js';
import { buildPmc, powerZones } from '../metrics/pmc.js';
import { config } from '../config.js';

export type Period = 'week' | 'month' | 'year';

const DAY = 86_400_000;
const isoDate = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: config.TZ }); // YYYY-MM-DD
const today = () => isoDate(new Date());
const shift = (iso: string, days: number) => isoDate(new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY));
const fmtH = (s: number) => `${Math.floor(s / 3600)}:${String(Math.round((s % 3600) / 60)).padStart(2, '0')}`;
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

function range(period: Period) {
  const to = shift(today(), 1);
  const days = period === 'week' ? 7 : period === 'month' ? 30 : 365;
  const from = shift(to, -days);
  return { from, to, prevFrom: shift(from, -days), days };
}

function sumZones(acts: Activity[], field: 'hr_zones_s' | 'power_zones_s', n: number): number[] {
  const out = Array(n).fill(0);
  for (const a of acts) {
    const z = a[field] ? (JSON.parse(a[field]!) as number[]) : [];
    z.slice(0, n).forEach((s, i) => (out[i] += s));
  }
  return out;
}

interface CurveRes { ftp_estimate_w?: number; season_bests?: Record<string, { watts: number }> }
async function curve(n: number): Promise<CurveRes | null> {
  try {
    const r = await callGarmin<CurveRes>('get_power_duration_curve', { num_activities: Math.min(Math.max(n, 1), 50), activity_type: 'cycling' });
    return typeof r === 'object' ? r : null;
  } catch {
    return null;
  }
}
const bests = (r: CurveRes | null) => Object.fromEntries(Object.entries(r?.season_bests ?? {}).map(([k, v]) => [k, v.watts]));

/** Numbers for the /summary text (Claude interprets them). */
export async function buildSummaryFacts(period: Period): Promise<Record<string, unknown>> {
  const { from, to, prevFrom } = range(period);
  const all = repo.allActivities();
  const rides = all.filter((a) => isCycling(a.type) && a.start_time >= from && a.start_time < to);
  const prevRides = all.filter((a) => isCycling(a.type) && a.start_time >= prevFrom && a.start_time < from);
  const profile = repo.getProfile();

  const totals = (xs: Activity[]) => ({
    rides: xs.length,
    km: +(sum(xs.map((a) => a.distance_m)) / 1000).toFixed(1),
    time: fmtH(sum(xs.map((a) => a.duration_s))),
    elevation_m: Math.round(sum(xs.map((a) => a.elevation_m))),
    tss: Math.round(sum(xs.map((a) => a.tss))),
    calories: Math.round(sum(xs.map((a) => a.calories))),
  });

  const daily = new Map<string, number>();
  for (const a of all) daily.set(a.start_time.slice(0, 10), (daily.get(a.start_time.slice(0, 10)) ?? 0) + (a.tss ?? 0));
  const last = buildPmc(daily, today()).at(-1);

  const [curP, refP] = await Promise.all([curve(rides.length), curve(50)]);

  const hp = await getHrZoneProfile();
  const hrSecs = sumZones(rides, 'hr_zones_s', 5);
  const hrZones = hp
    ? (() => {
        const f = [hp.zone1Floor, hp.zone2Floor, hp.zone3Floor, hp.zone4Floor, hp.zone5Floor, hp.maxHeartRateUsed + 1];
        return f.slice(0, 5).map((lo, i) => ({ zone: `Z${i + 1}`, bpm: `${lo}–${f[i + 1] - 1}`, minutes: Math.round(hrSecs[i] / 60) }));
      })()
    : [];
  const ftp = profile.ftp;
  const pwSecs = sumZones(rides, 'power_zones_s', 7);
  const pwZones = ftp
    ? powerZones(ftp).map((z, i) => ({ zone: `Z${z.n}`, watts: z.hiW == null ? `${z.loW}+` : `${z.loW}–${z.hiW}`, minutes: Math.round(pwSecs[i] / 60) }))
    : [];
  const maxHrSeen = Math.max(0, ...rides.map((a) => a.max_hr ?? 0));

  return {
    period: period === 'week' ? 'останні 7 днів' : period === 'month' ? 'останні 30 днів' : 'останні 12 місяців',
    current: totals(rides),
    previous_period: totals(prevRides),
    pmc_today: last && { ctl: +last.ctl.toFixed(1), atl: +last.atl.toFixed(1), tsb: +last.tsb.toFixed(1) },
    ftp_profile: ftp,
    ftp_estimate_from_20min: refP?.ftp_estimate_w,
    weight_kg: profile.weight,
    power_bests_period: bests(curP),
    power_bests_50_rides: bests(refP),
    hr_zones: hrZones,
    hr_zone_profile: hp && { sport: hp.sport, max_hr: hp.maxHeartRateUsed },
    power_zones: pwZones,
    max_hr_seen: maxHrSeen,
    hr_zones_possibly_stale: !!hp && maxHrSeen >= hp.maxHeartRateUsed,
  };
}
