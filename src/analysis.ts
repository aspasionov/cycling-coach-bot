import { repo, type Activity } from './db/repo.js';
import { callGarmin } from './garmin/mcpClient.js';
import { isCycling } from './garmin/types.js';
import { runAgent } from './claude/agent.js';
import { deliver } from './bot/telegram.js';

const isRace = (a: Activity) =>
  /\brace\b|гонк|crit|\btt\b|time trial|zrl|zracing/i.test(a.name ?? '') || (a.raw ? JSON.parse(a.raw).event_type === 'race' : false);

/** Recent rides with power, for trend context (NP and efficiency NP/HR). */
function recentRides(a: Activity) {
  return repo.allActivities()
    .filter((x) => isCycling(x.type) && x.np && x.start_time <= a.start_time)
    .slice(-10)
    .map((x) => ({
      date: x.start_time.slice(0, 10),
      name: x.name,
      np: x.np,
      avg_hr: x.avg_hr,
      efficiency_np_hr: x.np && x.avg_hr ? +(x.np / x.avg_hr).toFixed(2) : null,
      tss: x.tss,
      this_ride: x.id === a.id,
    }));
}

export async function analyzeActivity(a: Activity, auto = false) {
  const race = isRace(a);
  let fitFacts: Record<string, unknown> = {};
  if (isCycling(a.type)) {
    const fit = await callGarmin<Record<string, unknown>>('get_activity_fit_data', { activity_id: a.id }).catch(() => null);
    if (fit) {
      const { shifts: _s, ...rest } = fit;
      fitFacts = { ...rest, laps: Array.isArray(rest.laps) ? (rest.laps as unknown[]).slice(0, 30) : rest.laps };
    }
  }

  const res = await runAgent(
    `${auto ? 'Щойно завершилось нове тренування.' : 'Проаналізуй тренування.'} Тип: ${race ? 'ГОНКА' : 'тренування'}.
Activity (БД): ${JSON.stringify({ ...a, raw: undefined, power_curve: undefined })}
FIT аналіз (VI, grade_analysis, hr drift, laps, power curve заїзду): ${JSON.stringify(fitFacts)}
Останні заїзди з потужністю (для порівняння): ${JSON.stringify(recentRides(a))}
За потреби візьми з Garmin splits / weather / training effect / power curve за 50 заїздів.

Структура відповіді:
1. <b>Заголовок</b> — назва, дистанція, час, NP/avg W, W/kg, TSS/IF, HR avg/max + вердикт в 1 реченні.
2. <b>Що вийшло</b> — ${race ? 'пейсинг, де втрачено/виграно, атаки, фініш, розподіл сил' : 'чи виконано мету сесії, інтервали vs ціль, стабільність потужності, cardiac drift, каденс'}; порівняння з попередніми заїздами (NP, ефективність NP/пульс).
3. <b>Зони</b> — коротко час у пульсових зонах і зонах потужності.
4. <b>Що покращити</b> — 2-3 конкретні пункти.
5. <b>Відновлення і завтра</b> — з урахуванням TSB/форми.
Якщо є ознаки нового FTP або застарілих пульсових зон — скажи прямо.
Перед відповіддю виклич save_note(kind="analysis", activity_id=${a.id}) з 1-2 реченнями підсумку.`,
    { maxTurns: 20 },
  );
  await deliver(res);
  repo.markAnalyzed(a.id);
}
