import { repo, type Activity } from './db/repo.js';
import { runAgent } from './claude/agent.js';
import { deliver, sendImages } from './bot/telegram.js';
import { renderPng } from './charts/render.js';
import { zonesSpec, type ZoneRow } from './charts/specs/zones.js';
import { getHrZoneProfile } from './garmin/sync.js';
import { powerZones } from './metrics/pmc.js';
import { isCycling } from './garmin/types.js';

const isRace = (a: Activity) => /\brace\b|гонк|crit|tt\b|time trial|zrl|zracing/i.test(a.name ?? '') || (a.raw ? JSON.parse(a.raw).event_type === 'race' : false);

async function activityZonesChart(a: Activity) {
  const hz = a.hr_zones_s ? (JSON.parse(a.hr_zones_s) as number[]) : [];
  const pz = a.power_zones_s ? (JSON.parse(a.power_zones_s) as number[]) : [];
  const hp = await getHrZoneProfile();
  if (!hp || !hz.length) return null;
  const floors = [hp.zone1Floor, hp.zone2Floor, hp.zone3Floor, hp.zone4Floor, hp.zone5Floor, hp.maxHeartRateUsed + 1];
  const hrRows: ZoneRow[] = hz.slice(0, 5).map((s, i) => ({ zone: `Z${i + 1}`, range: `${floors[i]}–${floors[i + 1] - 1} bpm`, seconds: s }));
  const ftp = repo.getProfile().ftp;
  const pwRows: ZoneRow[] | null = ftp && pz.length
    ? powerZones(ftp).map((z, i) => ({ zone: `Z${z.n}`, range: z.hiW == null ? `${z.loW}+ W` : `${z.loW}–${z.hiW} W`, seconds: pz[i] ?? 0 }))
    : null;
  const sub = [a.np && `NP ${a.np} W`, a.tss && `TSS ${Math.round(a.tss)}`, a.intensity_factor && `IF ${a.intensity_factor}`, a.avg_hr && `HR ${a.avg_hr}`].filter(Boolean).join(' · ');
  return renderPng(zonesSpec(hrRows, pwRows, `${a.name ?? ''}`.slice(0, 60) + (sub ? `\n${sub}` : '')));
}

export async function analyzeActivity(a: Activity, auto = false) {
  const race = isRace(a);
  const chart = isCycling(a.type) ? await activityZonesChart(a).catch(() => null) : null;
  if (chart) await sendImages([{ name: `activity_${a.id}`, png: chart }]);

  const prompt = `${auto ? 'Щойно завершилось нове тренування.' : 'Проаналізуй тренування.'}
Activity id: ${a.id} (${a.name}, ${a.start_time}). Дані з БД: ${JSON.stringify({ ...a, raw: undefined })}
Тип: ${race ? 'ГОНКА' : 'тренування'}.

Візьми деталі з Garmin (get_activity, get_activity_splits / typed_splits, power/HR in timezones, weather якщо outdoor) та порівняй з подібними попередніми активностями.
Структура відповіді:
1. <b>Заголовок</b> — назва, дистанція, час, NP/avg W, W/kg, TSS/IF, HR avg/max.
2. Що вийшло: ${race ? 'пейсинг, де втрачено/виграно, атаки, фініш, чи правильно розподілені сили' : 'чи виконано мету сесії, інтервали vs ціль, стабільність потужності, cardiac drift/decoupling, каденс'}.
3. Що покращити — 2-3 конкретні пункти.
4. Відновлення і що робити завтра (з урахуванням TSB/форми).
Якщо є ознаки нового FTP або застарілих пульсових зон — скажи прямо.
В кінці виклич save_note(kind="analysis", activity_id) з 1-2 реченнями підсумку.`;
  const res = await runAgent(prompt, { maxTurns: 20 });
  await deliver(res);
  repo.markAnalyzed(a.id);
}
