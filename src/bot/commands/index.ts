import type { Bot } from 'grammy';
import { repo, type Settings } from '../../db/repo.js';
import { runAgent } from '../../claude/agent.js';
import { deliver, handler, sendText } from '../telegram.js';
import { sendReport } from '../../report.js';
import { buildPlanCharts, PLAN_CHART_INFO, PLAN_CHART_NAMES } from '../../planReport.js';
import { buildWorkoutCharts, WORKOUT_CHART_INFO, WORKOUT_CHART_NAMES } from '../../workoutReport.js';
import { analyzeActivity } from '../../analysis.js';
import { backfill, syncRecent } from '../../garmin/sync.js';
import { buildSummary, CHART_INFO, type Period } from '../../summary/build.js';
import { pmcSeries } from '../../claude/context.js';
import { zwiftEnabled } from '../../zwift/api.js';
import { config } from '../../config.js';

export const COMMANDS = [
  { command: 'analyze', description: 'Аналіз останнього тренування (/analyze 2 — передостаннього)' },
  { command: 'summary', description: 'Статистика + графіки: week | month | year' },
  { command: 'plan', description: 'План на тиждень + .zwo архів' },
  { command: 'workout', description: 'Одне .zwo тренування на сьогодні' },
  { command: 'form', description: 'Готовність: форма, HRV, сон' },
  { command: 'events', description: 'Zwift івенти: race | group | workout | tt' },
  { command: 'race', description: 'Стратегія на Zwift гонку: /race <eventId>' },
  { command: 'ftp', description: 'FTP: поточне, оцінка, тренд' },
  { command: 'goal', description: 'Цілі: /goal <текст> | /goal done <id>' },
  { command: 'ask', description: 'Питання тренеру (або просто пиши текстом)' },
  { command: 'new', description: 'Почати новий діалог' },
  { command: 'settings', description: 'Налаштування' },
  { command: 'sync', description: 'Підтягнути історію з Garmin' },
];

const HELP = `🚴 <b>Coach bot</b>
Після кожного тренування сам надсилаю аналіз.

${COMMANDS.map((c) => `/${c.command} — ${c.description}`).join('\n')}`;

const weekStart = () => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: config.TZ }));
  const add = ((8 - d.getDay()) % 7) || 7; // next Monday
  d.setDate(d.getDate() + add);
  return d.toLocaleDateString('sv-SE');
};

export function registerCommands(bot: Bot) {
  bot.command(['start', 'help'], (ctx) => sendText(HELP).then(() => undefined));

  bot.command('sync', handler(async () => {
    const n = await backfill(300);
    await sendText(`✅ Синхронізовано ${n} нових активностей. Всього в БД: ${repo.allActivities().length}.`);
  }));

  bot.command('analyze', handler(async (_ctx, arg) => {
    await syncRecent(5);
    const n = Math.max(1, parseInt(arg) || 1);
    const a = repo.latestActivities(n).at(n - 1);
    if (!a) return sendText('Немає активностей. Спробуй /sync');
    await analyzeActivity(a);
  }));

  bot.command('summary', handler(async (_ctx, arg) => {
    const period = (['week', 'month', 'year'].includes(arg) ? arg : 'week') as Period;
    await syncRecent(10);
    const s = await buildSummary(period);
    const periodTitle = period === 'week' ? 'тиждень' : period === 'month' ? 'місяць' : 'рік';
    await sendReport({
      heading: `📊 <b>Підсумок за ${periodTitle}</b>`,
      images: s.images,
      info: CHART_INFO,
      task: `Ти коментуєш графіки підсумку тренувань велосипедиста. Дані (ті самі числа, що на графіках):
${JSON.stringify(s.facts)}
Для zones обовʼязково назви межі пульсових зон і чи вони актуальні (hr_zones_possibly_stale, max_hr_seen). Garmin тягни лише якщо бракує даних.`,
      headerHint: '2-4 рядки: км, час, набір, TSS, кількість заїздів і зміна vs попередній період у %',
      extra: { conclusion: ['✅ <b>Що робити далі</b>', '3 конкретні дії на наступний період, кожна з нового рядка з "• "'] },
      maxTurns: 6,
    });
  }, 'upload_photo'));

  bot.command('plan', handler(async (_ctx, arg) => {
    await syncRecent(5);
    const start = weekStart();
    await sendReport({
      heading: `🗓 <b>План на тиждень з ${start}</b>`,
      images: [],
      late: { names: PLAN_CHART_NAMES, build: buildPlanCharts },
      info: PLAN_CHART_INFO,
      task: `Склади план тренувань на 7 днів з ${start} (понеділок).
${arg ? `Побажання атлета: ${arg}` : ''}
Кроки:
1. Оціни поточну форму (TSB з контексту, training readiness, HRV, сон з Garmin) і цілі.
2. ${zwiftEnabled() ? 'Подивись Zwift івенти на тиждень (zwift_events within_hours=168, під категорію атлета) — встав 1-2 доречні (гонка/груповий заїзд) замість відповідних сесій.' : 'Zwift недоступний — без івентів.'}
3. Дотримуйся налаштувань: години/тиждень, дні, indoor/outdoor.
4. Виклич build_workouts для всіх indoor сесій (крім відпочинку та івентів).
5. Виклич submit_plan з УСІМА 7 днями (включно з відпочинком та івентами, для івенту — event_id і event_start_local у ${config.TZ}).
Атлет отримає графіки: план тижня (TSS по днях), прогноз CTL/ATL/TSB, профілі .zwo тренувань, розподіл інтенсивності — коментуй їх, знаючи свій план.`,
      headerHint: 'ідея тижня в 2-3 реченнях: фокус, сумарний TSS, очікувана зміна CTL',
      extra: {
        days: ['📋 <b>По днях</b>', 'список по днях: "• Пн 01.12 — назва, хв, TSS — мета" (для івентів час і id)'],
        events: ['🏁 <b>Рекомендовані івенти</b>', 'івенти з часом, id і чому саме вони; порожній рядок якщо івентів нема'],
      },
      maxTurns: 30,
      zipName: `plan_${start}`,
    });
  }, 'upload_document'));

  bot.command('workout', handler(async (_ctx, arg) => {
    await sendReport({
      heading: `🏋️ <b>Тренування на сьогодні</b>`,
      images: [],
      late: { names: WORKOUT_CHART_NAMES, build: buildWorkoutCharts },
      info: WORKOUT_CHART_INFO,
      task: `Створи ОДНЕ тренування на сьогодні для Zwift${arg ? `: ${arg}` : ' з урахуванням поточної форми, цілей і останніх тренувань'}.
Перевір readiness/HRV/сон у Garmin і TSB з контексту — якщо атлет втомлений, полегши сесію і поясни чому.
Виклич build_workouts рівно з одним тренуванням (day = сьогодні). Додай короткі мотивуючі textevents українською.
Атлет отримає графіки: профіль тренування, час у зонах потужності, вплив на форму — коментуй їх.`,
      headerHint: 'назва, тривалість, ~TSS і мета сесії в 1-2 реченнях; якщо полегшено через втому — скажи',
      extra: {
        how: ['📋 <b>Як виконувати</b>', 'кроки по блоках з ватами (від FTP) і каденсом, кожен з нового рядка з "• "; на що звернути увагу'],
        fuel: ['🍌 <b>Харчування</b>', '1-2 рядки: що їсти/пити до і під час (якщо сесія > 60 хв або інтенсивна); інакше порожній рядок'],
      },
      maxTurns: 12,
      zipName: 'workout',
    });
  }, 'upload_document'));

  bot.command('form', handler(async () => {
    await sendText((await runAgent(FORM_PROMPT, { maxTurns: 12 })).text);
  }));

  bot.command('events', handler(async (_ctx, arg) => {
    if (!zwiftEnabled()) return sendText('Zwift логін не налаштований (ZWIFT_USERNAME / ZWIFT_PASSWORD).');
    const type = ['race', 'group', 'ride', 'workout', 'tt'].find((t) => arg.includes(t));
    const res = await runAgent(
      `Покажи найближчі (48 год) Zwift івенти${type ? ` типу ${type}` : ''}, підходящі для атлета (категорія з zwift_profile). Відбери 8-10 найкращих з урахуванням форми і цілей. Для кожного: час (${config.TZ}), назва, дистанція/тривалість, категорії, <code>id</code>, одне речення чому підходить. В кінці — 1 рекомендація №1.`,
      { maxTurns: 8 },
    );
    await sendText(res.text);
  }));

  bot.command('race', handler(async (_ctx, arg) => {
    const id = parseInt(arg);
    if (!id) return sendText('Використання: /race &lt;eventId&gt; (id з /events)');
    const res = await runAgent(
      `Підготуй стратегію на Zwift івент ${id}. Візьми деталі (zwift_event), профіль (zwift_profile), поточну форму і power curve з Garmin.
Дай: огляд маршруту/дистанції, ключові моменти (підйоми, спринти), пейсинг у ваттах і W/kg по фазах (старт, середина, фініш), харчування, розминку.
Виклич build_workouts з розминкою ~15-20 хв під цей івент (day = дата івенту).`,
      { maxTurns: 15 },
    );
    await deliver(res, `race_${id}_warmup`);
  }, 'upload_document'));

  bot.command('ftp', handler(async () => {
    const res = await runAgent(
      `FTP аналіз: FTP профілю, FTP Garmin (get_cycling_ftp), оцінка з power curve (get_power_duration_curve 20-30 заїздів), zFTP у Zwift (якщо доступно). Порівняй, поясни розбіжності, рекомендуй значення і чи треба тест (який саме). W/kg з вагою. Якщо атлет підтвердить — використай set_ftp. Наприкінці покажи зони потужності Coggan від рекомендованого FTP.`,
      { maxTurns: 10 },
    );
    await sendText(res.text);
  }));

  bot.command('goal', handler(async (_ctx, arg) => {
    const done = arg.match(/^done\s+(\d+)/);
    if (done) {
      repo.closeGoal(+done[1]);
    } else if (arg) {
      const date = arg.match(/\d{4}-\d{2}-\d{2}/)?.[0];
      repo.addGoal(arg, date);
    }
    const goals = repo.activeGoals();
    await sendText(goals.length ? `🎯 <b>Цілі</b>\n${goals.map((g) => `${g.id}. ${g.text}${g.target_date ? ` (${g.target_date})` : ''}`).join('\n')}\n\nЗакрити: /goal done &lt;id&gt;` : 'Цілей нема. Додай: /goal Гонка ZRL B 2027-03-01, FTP 260');
  }));

  bot.command('new', async () => {
    repo.setChatSession(undefined);
    await sendText('🆕 Новий діалог.');
  });

  bot.command('settings', handler(async (_ctx, arg) => {
    const [key, ...rest] = arg.split(/\s+/);
    const val = rest.join(' ');
    const patch: Partial<Settings> = {};
    if (key === 'briefing') {
      if (val === 'off') patch.briefingEnabled = false;
      else if (/^\d{1,2}:\d{2}$/.test(val)) Object.assign(patch, { briefingEnabled: true, briefingTime: val.padStart(5, '0') });
    } else if (key === 'hours' && +val > 0) patch.weeklyHours = +val;
    else if (key === 'days' && val) patch.trainingDays = val;
    else if (key === 'env' && ['indoor', 'outdoor', 'mixed'].includes(val)) patch.environment = val as Settings['environment'];
    else if (key === 'weight' && +val > 0) repo.updateProfile({ weight: +val });
    else if (key === 'ftp' && +val > 0) repo.updateProfile({ ftp: +val });
    const s = Object.keys(patch).length ? repo.updateSettings(patch) : repo.getSettings();
    const p = repo.getProfile();
    await sendText(`⚙️ <b>Налаштування</b>
Брифінг: ${s.briefingEnabled ? s.briefingTime : 'вимк.'}  — <code>/settings briefing 07:30|off</code>
Годин/тиждень: ${s.weeklyHours} — <code>/settings hours 7</code>
Дні: ${s.trainingDays} — <code>/settings days Вт Чт Сб Нд</code>
Середовище: ${s.environment} — <code>/settings env indoor|outdoor|mixed</code>
FTP: ${p.ftp ?? '—'} W — <code>/settings ftp 240</code>
Вага: ${p.weight ?? '—'} кг — <code>/settings weight 72</code>
Max HR: ${p.maxHr ?? '—'}`);
  }));

  const ask = handler(async (ctx, arg) => {
    const text = arg || ctx.message?.text || '';
    if (!text) return sendText('Напиши питання.');
    const resume = repo.getChatSession();
    let res;
    try {
      res = await runAgent(text, { resume, maxTurns: 15 });
    } catch (e) {
      if (!resume) throw e;
      res = await runAgent(text, { maxTurns: 15 }); // stale session → fresh
    }
    if (res.sessionId) repo.setChatSession(res.sessionId);
    await deliver(res);
  });
  bot.command('ask', ask);
  bot.on('message:text', (ctx, next) => (ctx.message.text.startsWith('/') ? next() : ask(ctx)));
}

export const FORM_PROMPT = `Оцінка готовності на сьогодні. Візьми з Garmin: training readiness, HRV (status/trend), сон минулої ночі, body battery, resting HR, recovery time. Плюс TSB з контексту.
Відповідь: <b>Готовність</b> X/100 і вердикт (🟢 можна інтенсивно / 🟡 помірно / 🔴 відновлення), 3-5 рядків ключових метрик з порівнянням до норми, і конкретна рекомендація тренування на сьогодні (тип, тривалість, зони).`;

export function todayPmc() {
  return pmcSeries().at(-1);
}
