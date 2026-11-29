import { repo, type Activity } from '../db/repo.js';
import { callGarmin } from '../garmin/mcpClient.js';
import { getHrZoneProfile } from '../garmin/sync.js';
import { isCycling } from '../garmin/types.js';
import { buildPmc, powerZones } from '../metrics/pmc.js';
import { renderPng } from '../charts/render.js';
import { volumeSpec, type VolumeRow } from '../charts/specs/volume.js';
import { pmcSpec } from '../charts/specs/pmc.js';
import { powerCurveSpec, type CurvePoint } from '../charts/specs/powerCurve.js';
import { zonesSpec, type ZoneRow } from '../charts/specs/zones.js';
import { loadFocusSpec, LOAD_COLORS, type LoadBand } from '../charts/specs/loadFocus.js';
import { ftpTrendSpec } from '../charts/specs/ftpTrend.js';
import { config } from '../config.js';

export type Period = 'week' | 'month' | 'year';

const DAY = 86_400_000;
const isoDate = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: config.TZ }); // YYYY-MM-DD
const today = () => isoDate(new Date());
const shift = (iso: string, days: number) => isoDate(new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY));
const fmtH = (s: number) => `${Math.floor(s / 3600)}:${String(Math.round((s % 3600) / 60)).padStart(2, '0')}`;
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
const DOW = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MONTHS = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];

function range(period: Period) {
  const to = shift(today(), 1);
  const days = period === 'week' ? 7 : period === 'month' ? 30 : 365;
  const from = shift(to, -days);
  return { from, to, prevFrom: shift(from, -days), days };
}

function volumeRows(acts: Activity[], period: Period, from: string, days: number): VolumeRow[] {
  const buckets = new Map<string, VolumeRow>();
  const keyOf = (iso: string) => {
    if (period === 'week') return iso;
    if (period === 'month') {
      const idx = Math.floor((Date.parse(iso) - Date.parse(from)) / (7 * DAY));
      return shift(from, idx * 7);
    }
    return iso.slice(0, 7);
  };
  const labelOf = (key: string) => {
    if (period === 'week') return DOW[new Date(`${key}T12:00:00Z`).getUTCDay()];
    if (period === 'month') return key.slice(8, 10) + '.' + key.slice(5, 7);
    return MONTHS[+key.slice(5, 7) - 1];
  };
  // pre-create empty buckets so gaps are visible
  if (period === 'week') for (let i = 0; i < days; i++) buckets.set(shift(from, i), { label: '', km: 0, hours: 0, elevation: 0 });
  if (period === 'month') for (let i = 0; i < days; i += 7) buckets.set(shift(from, i), { label: '', km: 0, hours: 0, elevation: 0 });
  if (period === 'year') for (let i = 11; i >= 0; i--) {
    const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i);
    buckets.set(d.toISOString().slice(0, 7), { label: '', km: 0, hours: 0, elevation: 0 });
  }
  for (const a of acts) {
    const k = keyOf(a.start_time.slice(0, 10));
    const b = buckets.get(k) ?? { label: '', km: 0, hours: 0, elevation: 0 };
    b.km += (a.distance_m ?? 0) / 1000;
    b.hours += (a.duration_s ?? 0) / 3600;
    b.elevation += a.elevation_m ?? 0;
    buckets.set(k, b);
  }
  return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ ...v, label: labelOf(k), km: +v.km.toFixed(1), hours: +v.hours.toFixed(2), elevation: Math.round(v.elevation) }));
}

function sumZones(acts: Activity[], field: 'hr_zones_s' | 'power_zones_s', n: number): number[] {
  const out = Array(n).fill(0);
  for (const a of acts) {
    const z = a[field] ? (JSON.parse(a[field]!) as number[]) : [];
    z.slice(0, n).forEach((s, i) => (out[i] += s));
  }
  return out;
}

const DURATIONS: Record<string, number> = { '5s': 5, '30s': 30, '1min': 60, '5min': 300, '10min': 600, '20min': 1200, '60min': 3600 };
interface CurveRes { ftp_estimate_w?: number; season_bests?: Record<string, { watts: number }> }
async function curve(n: number): Promise<CurveRes | null> {
  try {
    const r = await callGarmin<CurveRes>('get_power_duration_curve', { num_activities: Math.min(Math.max(n, 1), 50), activity_type: 'cycling' });
    return typeof r === 'object' ? r : null;
  } catch {
    return null;
  }
}
const curvePoints = (r: CurveRes | null, series: string): CurvePoint[] =>
  Object.entries(r?.season_bests ?? {}).filter(([k]) => DURATIONS[k]).map(([k, v]) => ({ seconds: DURATIONS[k], watts: v.watts, series }));

/** Telegram caption info per chart: what it is and how to read it. */
export const CHART_INFO: Record<string, { title: string; howTo: string }> = {
  volume: {
    title: '📏 Обсяг',
    howTo: 'Сині стовпці — кілометри (ліва вісь), помаранчева лінія — набір висоти (права вісь). Показує, як розподілене навантаження по днях/тижнях.',
  },
  pmc: {
    title: '📈 Форма: Fitness / Fatigue / Form',
    howTo: 'Сірі стовпці — TSS кожного дня. Синя лінія CTL — фітнес (навантаження за ~6 тижнів), фіолетова ATL — втома (~7 днів), помаранчева TSB = CTL − ATL — свіжість. TSB від −10 до −30 — продуктивне тренування, нижче −30 — ризик перевтоми, +5…+25 — свіжий, готовий до гонки.',
  },
  power_curve: {
    title: '⚡ Power curve',
    howTo: 'Найкраща середня потужність за кожну тривалість: 5 с — спринт, 1 хв — анаеробна, 5 хв — VO2max, 20 хв — близько до FTP. Помаранчева — цей період, синя — найкраще за останні 50 заїздів. Якщо помаранчева нижче — є куди рости саме на цих тривалостях.',
  },
  zones: {
    title: '❤️ Пульсові зони і зони потужності',
    howTo: 'Скільки часу ти провів у кожній зоні (довжина смуги — частка часу, справа — год:хв і %). Ліворуч — межі зон у bpm (з профілю Garmin) і у ватах (від FTP). Для бази більшість часу має бути в Z1–Z2.',
  },
  load_focus: {
    title: '🎯 Training Load Focus',
    howTo: 'Навантаження за 4 тижні у трьох категоріях. Сірий прямокутник — рекомендований Garmin діапазон, кольоровий стовпець — твоє фактичне. Нижче сірого — дефіцит цього типу навантаження.',
  },
  intensity: {
    title: '🎯 Розподіл інтенсивності',
    howTo: 'Частка часу на низькій (Z1–Z2), середній (Z3–Z4) і високій (Z5+) інтенсивності за потужністю. Класичний поляризований підхід: ~75–80% низька, ~5–10% середня, ~15–20% висока.',
  },
  ftp: {
    title: '🏋️ FTP і W/kg',
    howTo: 'Синя ступінчаста лінія — FTP (ліва вісь), зелений пунктир — W/kg (права вісь). Росте — тренування працюють.',
  },
};

export interface SummaryResult {
  images: { name: string; png: Buffer }[];
  facts: Record<string, unknown>; // numbers for Claude's text
}

export async function buildSummary(period: Period): Promise<SummaryResult> {
  const { from, to, prevFrom, days } = range(period);
  const all = repo.allActivities();
  const inPeriod = all.filter((a) => a.start_time >= from && a.start_time < to);
  const prev = all.filter((a) => a.start_time >= prevFrom && a.start_time < from);
  const rides = inPeriod.filter((a) => isCycling(a.type));
  const profile = repo.getProfile();
  const images: SummaryResult['images'] = [];
  const periodLabel = period === 'week' ? '7 днів' : period === 'month' ? '30 днів' : '12 місяців';

  const totals = (xs: Activity[]) => ({
    rides: xs.length,
    km: +(sum(xs.map((a) => a.distance_m)) / 1000).toFixed(1),
    time: fmtH(sum(xs.map((a) => a.duration_s))),
    elevation_m: Math.round(sum(xs.map((a) => a.elevation_m))),
    tss: Math.round(sum(xs.map((a) => a.tss))),
    calories: Math.round(sum(xs.map((a) => a.calories))),
  });
  const cur = totals(rides);
  const prv = totals(prev.filter((a) => isCycling(a.type)));

  // 1. volume
  images.push({ name: 'volume', png: await renderPng(volumeSpec(volumeRows(rides, period, from, days), 'Обсяг', `${periodLabel} · ${cur.km} км · ${cur.time} год · ${cur.elevation_m} м`, period === 'week' ? 'день' : period === 'month' ? 'тиждень (дата початку)' : 'місяць')) });

  // 2. PMC (always last 6 weeks for week, else whole period)
  const daily = new Map<string, number>();
  for (const a of all) daily.set(a.start_time.slice(0, 10), (daily.get(a.start_time.slice(0, 10)) ?? 0) + (a.tss ?? 0));
  const pmc = buildPmc(daily, today());
  const last = pmc.at(-1);
  const pmcWindow = pmc.slice(-(period === 'week' ? 42 : days));
  if (pmcWindow.length) images.push({ name: 'pmc', png: await renderPng(pmcSpec(pmcWindow, `CTL ${last?.ctl.toFixed(0)} · ATL ${last?.atl.toFixed(0)} · TSB ${last?.tsb.toFixed(0)}`)) });

  // 3. power curve: period vs last 50 rides
  const [curP, refP] = await Promise.all([curve(rides.length), curve(50)]);
  const pts = [...curvePoints(curP, `Цей період (${periodLabel})`), ...curvePoints(refP, 'Найкраще за 50 заїздів')];
  if (pts.length) images.push({ name: 'power_curve', png: await renderPng(powerCurveSpec(pts, `оцінка FTP Garmin: ${refP?.ftp_estimate_w ?? '—'} W`, profile.weight)) });

  // 4. HR + power zones
  const hrProfile = await getHrZoneProfile();
  const hrSecs = sumZones(rides, 'hr_zones_s', 5);
  let hrRows: ZoneRow[] = [];
  if (hrProfile) {
    const floors = [hrProfile.zone1Floor, hrProfile.zone2Floor, hrProfile.zone3Floor, hrProfile.zone4Floor, hrProfile.zone5Floor, hrProfile.maxHeartRateUsed + 1];
    hrRows = floors.slice(0, 5).map((f, i) => ({ zone: `Z${i + 1}`, range: `${f}–${floors[i + 1] - 1} bpm`, seconds: hrSecs[i] }));
  }
  const ftp = profile.ftp;
  const pwSecs = sumZones(rides, 'power_zones_s', 7);
  const pwRows: ZoneRow[] | null = ftp && pwSecs.some(Boolean)
    ? powerZones(ftp).map((z, i) => ({ zone: `Z${z.n}`, range: z.hiW == null ? `${z.loW}+ W` : `${z.loW}–${z.hiW} W`, seconds: pwSecs[i] }))
    : null;
  const maxHrSeen = Math.max(0, ...rides.map((a) => a.max_hr ?? 0));
  const zonesStale = !!hrProfile && maxHrSeen >= hrProfile.maxHeartRateUsed;
  if (hrRows.length) {
    images.push({
      name: 'zones',
      png: await renderPng(zonesSpec(hrRows, pwRows, `${periodLabel} · пульс: ${hrProfile!.sport} профіль, max ${hrProfile!.maxHeartRateUsed}${ftp ? ` · FTP ${ftp} W` : ''}`)),
    });
  }

  // 5. Load focus (Garmin) or own intensity split
  let loadFacts: unknown = null;
  try {
    const lb = await callGarmin<unknown>('get_training_load_balance', { date: today() });
    if (lb && typeof lb === 'object') {
      const o = lb as Record<string, { load?: number; target_min?: number; target_max?: number; min?: number; max?: number }> & { feedback?: string };
      const pick = (keys: string[]) => keys.map((k) => o[k]).find(Boolean);
      const b = [
        ['Low aerobic', pick(['aerobic_low', 'low_aerobic', 'aerobicLow']), LOAD_COLORS.low],
        ['High aerobic', pick(['aerobic_high', 'high_aerobic', 'aerobicHigh']), LOAD_COLORS.high],
        ['Anaerobic', pick(['anaerobic']), LOAD_COLORS.anaerobic],
      ] as const;
      const bands: LoadBand[] = b.filter(([, v]) => v?.load != null).map(([band, v, color]) => ({ band, load: v!.load!, min: v!.target_min ?? v!.min ?? 0, max: v!.target_max ?? v!.max ?? 0, color }));
      if (bands.length) {
        loadFacts = lb;
        images.push({ name: 'load_focus', png: await renderPng(loadFocusSpec(bands, `Garmin: ${o.feedback ?? ''}`)) });
      }
    }
  } catch { /* no data */ }
  if (!loadFacts && pwSecs.some(Boolean)) {
    const total = sum(pwSecs) || 1;
    const split = [sum(pwSecs.slice(0, 2)), sum(pwSecs.slice(2, 4)), sum(pwSecs.slice(4))].map((s) => Math.round((s / total) * 100));
    loadFacts = { source: 'power zones time split %', low: split[0], mid: split[1], high: split[2] };
    images.push({
      name: 'intensity',
      png: await renderPng(loadFocusSpec([
        { band: 'Z1–Z2 (низька)', load: split[0], min: 0, max: 0, color: LOAD_COLORS.low },
        { band: 'Z3–Z4 (середня)', load: split[1], min: 0, max: 0, color: LOAD_COLORS.high },
        { band: 'Z5+ (висока)', load: split[2], min: 0, max: 0, color: LOAD_COLORS.anaerobic },
      ], 'розподіл часу за потужністю', '% часу')),
    });
  }

  // 6. FTP trend
  const fh = repo.ftpHistory();
  if (fh.length >= 2) {
    const w = profile.weight;
    images.push({ name: 'ftp', png: await renderPng(ftpTrendSpec(fh.map((r) => ({ date: r.date, ftp: r.ftp, wkg: (r.weight ?? w) ? +(r.ftp / (r.weight ?? w)!).toFixed(2) : null })), `зараз ${fh.at(-1)!.ftp} W${w ? ` · ${(fh.at(-1)!.ftp / w).toFixed(2)} W/kg` : ''}`)) });
  }

  return {
    images: images.slice(0, 10),
    facts: {
      period: periodLabel,
      current: cur,
      previous_period: prv,
      pmc_today: last && { ctl: +last.ctl.toFixed(1), atl: +last.atl.toFixed(1), tsb: +last.tsb.toFixed(1) },
      ftp_profile: ftp,
      ftp_estimate_from_20min: refP?.ftp_estimate_w,
      weight_kg: profile.weight,
      power_bests_period: curP?.season_bests,
      power_bests_50_rides: refP?.season_bests,
      hr_zones: hrRows.map((r) => ({ zone: r.zone, range: r.range, minutes: Math.round(r.seconds / 60) })),
      power_zones: pwRows?.map((r) => ({ zone: r.zone, range: r.range, minutes: Math.round(r.seconds / 60) })),
      max_hr_seen: maxHrSeen,
      hr_zones_possibly_stale: zonesStale,
      load: loadFacts,
    },
  };
}
