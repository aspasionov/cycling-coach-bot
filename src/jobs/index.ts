import cron from 'node-cron';
import { config } from '../config.js';
import { repo } from '../db/repo.js';
import { backfill, syncRecent } from '../garmin/sync.js';
import { analyzeActivity } from '../analysis.js';
import { enqueue, sendText, withTyping } from '../bot/telegram.js';
import { runAgent } from '../claude/agent.js';
import { FORM_PROMPT } from '../bot/commands/index.js';
import { zwiftEnabled } from '../zwift/api.js';

const FRESH_MS = 36 * 3600_000;

export async function pollOnce() {
  if (repo.allActivities().length === 0) {
    const n = await backfill(200); // first run: history only, no analysis spam
    console.log(`[poll] initial backfill: ${n}`);
    return;
  }
  const fresh = await syncRecent(10);
  for (const a of fresh) {
    const ts = Date.parse(a.start_time.replace(' ', 'T'));
    if (Date.now() - ts > FRESH_MS) {
      repo.markAnalyzed(a.id);
      continue;
    }
    console.log(`[poll] new activity ${a.id} ${a.name}`);
    await withTyping(() => analyzeActivity(a, true));
  }
}

async function briefing() {
  const extra = zwiftEnabled() ? '\nДодай 2-3 Zwift івенти на сьогодні, що пасують до рекомендації (zwift_events within_hours=16).' : '';
  const res = await runAgent(`🌅 Ранковий брифінг.\n${FORM_PROMPT}${extra}\nПочни з "Доброго ранку".`, { maxTurns: 14 });
  await sendText(res.text);
}

export function startJobs() {
  cron.schedule(config.POLL_CRON, () => {
    enqueue(pollOnce).catch((e) => console.error('[poll]', e));
  }, { timezone: config.TZ });

  cron.schedule('* * * * *', () => {
    const s = repo.getSettings();
    if (!s.briefingEnabled) return;
    const now = new Date();
    const hhmm = now.toLocaleTimeString('en-GB', { timeZone: config.TZ, hour: '2-digit', minute: '2-digit' });
    const day = now.toLocaleDateString('sv-SE', { timeZone: config.TZ });
    if (hhmm !== s.briefingTime || repo.getValue('last_briefing') === day) return;
    repo.setValue('last_briefing', day);
    enqueue(() => withTyping(briefing)).catch((e) => console.error('[briefing]', e));
  }, { timezone: config.TZ });
}
