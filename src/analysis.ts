import { repo, type Activity } from './db/repo.js';
import { renderPng } from './charts/render.js';
import { zonesSpec, type ZoneRow } from './charts/specs/zones.js';
import { timelineSpec, type TimelinePoint } from './charts/specs/timeline.js';
import { powerCurveSpec, type CurvePoint } from './charts/specs/powerCurve.js';
import { compareSpec, type CompareRow } from './charts/specs/compare.js';
import { getHrZoneProfile } from './garmin/sync.js';
import { callGarmin } from './garmin/mcpClient.js';
import { powerZones } from './metrics/pmc.js';
import { isCycling } from './garmin/types.js';
import { sendReport, type ChartInfo, type ReportImage } from './report.js';
import { config } from './config.js';

export const ANALYSIS_CHART_INFO: Record<string, ChartInfo> = {
  timeline: {
    title: '⏱ Хронологія заїзду',
    howTo: 'Зверху — потужність (згладжена за 30 с), пунктир — твій FTP. Посередині — пульс (сірий пунктир — max HR профілю), знизу — каденс. Вісь X — хвилини від старту. Видно, де були атаки, інтервали і як пульс реагував на зусилля.',
  },
  zones: {
    title: '❤️ Час у зонах',
    howTo: 'Скільки часу в кожній зоні пульсу (bpm з профілю Garmin) і потужності (від FTP). Довжина смуги — частка часу, справа — хв:с і %.',
  },
  ride_curve: {
    title: '⚡ Power curve заїзду',
    howTo: 'Найкраща середня потужність цього заїзду на 5 с … 20 хв (помаранчева) проти твого найкращого за останні 50 заїздів (синя). Точки, де помаранчева торкається синьої, — особисті рекорди сезону.',
  },
  compare: {
    title: '📊 Порівняння з попередніми',
    howTo: 'Стовпці — NP (нормалізована потужність) останніх заїздів, помаранчевий — цей. Зелена лінія — ефективність NP/пульс: росте при тій самій інтенсивності — аеробна форма покращується.',
  },
};

const isRace = (a: Activity) =>
  /\brace\b|гонк|crit|\btt\b|time trial|zrl|zracing/i.test(a.name ?? '') || (a.raw ? JSON.parse(a.raw).event_type === 'race' : false);

// ---------- FIT records ----------
type Rec = Record<string, unknown>;
const num = (r: Rec, keys: string[]): number | null => {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
};

function toTimeline(records: Rec[]): TimelinePoint[] {
  if (!records.length) return [];
  const t0 = Date.parse(String(records[0].timestamp ?? records[0].time ?? ''));
  const raw = records.map((r, i) => {
    const ts = Date.parse(String(r.timestamp ?? r.time ?? ''));
    const sec = num(r, ['elapsed_s', 'elapsed_time', 'time_s']) ?? (Number.isFinite(ts) && Number.isFinite(t0) ? (ts - t0) / 1000 : i);
    return {
      sec,
      power: num(r, ['power', 'power_w', 'watts']),
      hr: num(r, ['heart_rate', 'heart_rate_bpm', 'hr']),
      cadence: num(r, ['cadence', 'cadence_rpm']),
      altitude: num(r, ['enhanced_altitude', 'altitude', 'altitude_m']),
    };
  });
  // 30 s rolling mean for power, 10 s for HR/cadence; then downsample to ≤ 600 points
  const roll = (key: 'power' | 'hr' | 'cadence', win: number) => {
    const out: (number | null)[] = [];
    let sum = 0;
    let n = 0;
    const q: (number | null)[] = [];
    for (const p of raw) {
      const v = p[key];
      q.push(v);
      if (v != null) { sum += v; n++; }
      if (q.length > win) {
        const old = q.shift();
        if (old != null) { sum -= old; n--; }
      }
      out.push(n ? sum / n : null);
    }
    return out;
  };
  const pw = roll('power', 30);
  const hr = roll('hr', 10);
  const cad = roll('cadence', 10);
  const step = Math.max(1, Math.ceil(raw.length / 600));
  const pts: TimelinePoint[] = [];
  for (let i = 0; i < raw.length; i += step) {
    pts.push({
      min: +(raw[i].sec / 60).toFixed(2),
      power: pw[i] != null ? Math.round(pw[i]!) : null,
      hr: hr[i] != null ? Math.round(hr[i]!) : null,
      cadence: cad[i] != null ? Math.round(cad[i]!) : null,
    });
  }
  return pts;
}

// ---------- power curve reference (cached per day: the call parses up to 50 FIT files) ----------
const CURVE_SECONDS: Record<string, number> = { '5s': 5, '30s': 30, '1min': 60, '5min': 300, '10min': 600, '20min': 1200, '60min': 3600 };
async function referenceCurve(): Promise<Record<string, number>> {
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: config.TZ });
  const cached = repo.getValue('ref_curve');
  if (cached) {
    const c = JSON.parse(cached) as { day: string; curve: Record<string, number> };
    if (c.day === day) return c.curve;
  }
  const r = await callGarmin<{ season_bests?: Record<string, { watts: number }> }>('get_power_duration_curve', { num_activities: 50, activity_type: 'cycling' });
  const curve = Object.fromEntries(Object.entries(r?.season_bests ?? {}).map(([k, v]) => [k, v.watts]));
  repo.setValue('ref_curve', JSON.stringify({ day, curve }));
  return curve;
}

// ---------- charts ----------
async function zonesChart(a: Activity, hp: Awaited<ReturnType<typeof getHrZoneProfile>>) {
  const hz = a.hr_zones_s ? (JSON.parse(a.hr_zones_s) as number[]) : [];
  const pz = a.power_zones_s ? (JSON.parse(a.power_zones_s) as number[]) : [];
  if (!hp || !hz.length) return null;
  const floors = [hp.zone1Floor, hp.zone2Floor, hp.zone3Floor, hp.zone4Floor, hp.zone5Floor, hp.maxHeartRateUsed + 1];
  const hrRows: ZoneRow[] = hz.slice(0, 5).map((s, i) => ({ zone: `Z${i + 1}`, range: `${floors[i]}–${floors[i + 1] - 1} bpm`, seconds: s }));
  const ftp = repo.getProfile().ftp;
  const pwRows: ZoneRow[] | null = ftp && pz.length
    ? powerZones(ftp).map((z, i) => ({ zone: `Z${z.n}`, range: z.hiW == null ? `${z.loW}+ W` : `${z.loW}–${z.hiW} W`, seconds: pz[i] ?? 0 }))
    : null;
  return renderPng(zonesSpec(hrRows, pwRows, `пульс: ${hp.sport} профіль, max ${hp.maxHeartRateUsed}${ftp ? ` · FTP ${ftp} W` : ''}`));
}

function compareRows(a: Activity): CompareRow[] {
  const prev = repo.allActivities()
    .filter((x) => isCycling(x.type) && x.np && x.start_time <= a.start_time)
    .slice(-10);
  return prev.map((x) => ({
    label: `${x.start_time.slice(8, 10)}.${x.start_time.slice(5, 7)}`,
    np: x.np,
    ef: x.np && x.avg_hr ? +(x.np / x.avg_hr).toFixed(2) : null,
    current: x.id === a.id,
  }));
}

const fmtDur = (s: number | null) => (s ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : '—');

export async function analyzeActivity(a: Activity, auto = false) {
  const race = isRace(a);
  const cycling = isCycling(a.type);
  const profile = repo.getProfile();
  const images: ReportImage[] = [];
  let fitFacts: Rec = {};

  if (cycling) {
    const [fit, hp, ref] = await Promise.all([
      callGarmin<Rec>('get_activity_fit_data', { activity_id: a.id, include_records: true }).catch((e) => (console.warn('[analyze] fit', e.message), null)),
      getHrZoneProfile(),
      referenceCurve().catch(() => ({}) as Record<string, number>),
    ]);

    // 1. timeline
    const records = (fit?.records ?? fit?.record ?? []) as Rec[];
    if (Array.isArray(records) && records.length) {
      const pts = toTimeline(records);
      if (!pts.some((p) => p.power != null || p.hr != null)) console.warn('[analyze] unknown record keys:', Object.keys(records[0]));
      else images.push({ name: 'timeline', png: await renderPng(timelineSpec(pts, `${a.name ?? ''}`.slice(0, 70), profile.ftp, hp?.maxHeartRateUsed)) });
    }
    // 2. zones
    const z = await zonesChart(a, hp).catch(() => null);
    if (z) images.push({ name: 'zones', png: z });
    // 3. ride power curve vs reference
    const rideCurve = (fit?.power_duration_curve ?? {}) as Record<string, number>;
    const pts: CurvePoint[] = [
      ...Object.entries(rideCurve).filter(([k]) => CURVE_SECONDS[k]).map(([k, w]) => ({ seconds: CURVE_SECONDS[k], watts: w, series: 'Цей заїзд' })),
      ...Object.entries(ref).filter(([k]) => CURVE_SECONDS[k]).map(([k, w]) => ({ seconds: CURVE_SECONDS[k], watts: w, series: 'Найкраще за 50 заїздів' })),
    ];
    if (Object.keys(rideCurve).length) images.push({ name: 'ride_curve', png: await renderPng(powerCurveSpec(pts, profile.weight ? `вага ${profile.weight} кг` : '', profile.weight)) });
    // 4. comparison
    const cmp = compareRows(a);
    if (cmp.length >= 3) images.push({ name: 'compare', png: await renderPng(compareSpec(cmp, `останні ${cmp.length} заїздів з потужністю`)) });

    if (fit) {
      const { records: _r, record: _r2, shifts: _s, ...rest } = fit;
      fitFacts = { ...rest, laps: Array.isArray(rest.laps) ? (rest.laps as unknown[]).slice(0, 30) : rest.laps, comparison: cmp, reference_curve_50_rides: ref };
    }
  }

  const w = profile.weight;
  await sendReport({
    heading: `${race ? '🏁' : '🚴'} <b>${a.name ?? 'Тренування'}</b>\n${a.start_time.slice(0, 16).replace('T', ' ')} · ${a.distance_m ? (a.distance_m / 1000).toFixed(1) + ' км' : ''} · ${fmtDur(a.duration_s)}${a.np ? ` · NP ${a.np} W${w ? ` (${(a.np / w).toFixed(2)} W/kg)` : ''}` : ''}${a.tss ? ` · TSS ${Math.round(a.tss)}` : ''}${a.avg_hr ? ` · HR ${a.avg_hr}/${a.max_hr}` : ''}`,
    images,
    info: ANALYSIS_CHART_INFO,
    task: `${auto ? 'Щойно завершилось нове тренування.' : 'Проаналізуй тренування.'} Тип: ${race ? 'ГОНКА' : 'тренування'}.
Activity (БД): ${JSON.stringify({ ...a, raw: undefined, power_curve: undefined })}
FIT аналіз (VI, grade_analysis, hr drift, laps, power curve, порівняння): ${JSON.stringify(fitFacts)}
За потреби візьми з Garmin splits / weather / training effect. ${race ? 'Оціни пейсинг, де втрачено/виграно, атаки, фініш.' : 'Оціни, чи виконано мету сесії, інтервали vs ціль, стабільність потужності, cardiac drift, каденс.'}
Якщо є ознаки нового FTP або застарілих пульсових зон — скажи прямо.
Перед фінальною відповіддю виклич save_note(kind="analysis", activity_id=${a.id}) з 1-2 реченнями підсумку.`,
    headerHint: 'вердикт заїзду в 1-2 реченнях (без повтору цифр з заголовка)',
    extra: {
      improve: ['🔧 <b>Що покращити</b>', '2-3 конкретні пункти, кожен з нового рядка з "• "'],
      next: ['🛌 <b>Відновлення і завтра</b>', 'що робити завтра з урахуванням TSB/форми: тип, тривалість, зони'],
    },
    maxTurns: 20,
  });
  repo.markAnalyzed(a.id);
}
