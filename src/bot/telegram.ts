import { Bot, InputFile, type Context } from 'grammy';
import { config } from '../config.js';
import { zipPlan, type PlannedWorkout } from '../zwo/zip.js';
import type { AgentResult } from '../claude/agent.js';

export const bot = new Bot(config.TELEGRAM_BOT_TOKEN);
export const chatId = config.TELEGRAM_CHAT_ID;

const LIMIT = 4000;

function split(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > LIMIT) {
    let cut = rest.lastIndexOf('\n\n', LIMIT);
    if (cut < LIMIT / 2) cut = rest.lastIndexOf('\n', LIMIT);
    if (cut < LIMIT / 2) cut = LIMIT;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

const stripTags = (s: string) => s.replace(/<[^>]+>/g, '');

/** Sends HTML; falls back to plain text when Telegram rejects the markup. */
export async function sendText(text: string) {
  for (const part of split(text || '—')) {
    try {
      await bot.api.sendMessage(chatId, part, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
    } catch {
      await bot.api.sendMessage(chatId, stripTags(part));
    }
  }
}

export async function sendImages(images: { name: string; png: Buffer }[], caption?: string) {
  if (!images.length) return;
  if (images.length === 1) {
    await bot.api.sendPhoto(chatId, new InputFile(images[0].png, `${images[0].name}.png`), caption ? { caption } : {});
    return;
  }
  await bot.api.sendMediaGroup(
    chatId,
    images.slice(0, 10).map((img, i) => ({ type: 'photo' as const, media: new InputFile(img.png, `${img.name}.png`), ...(i === 0 && caption ? { caption } : {}) })),
  );
}

export async function sendWorkouts(workouts: PlannedWorkout[], fileBase: string) {
  if (!workouts.length) return;
  const readme = [
    'Як додати тренування в Zwift:',
    '1. Розпакуй архів.',
    '2. Скопіюй .zwo файли в папку:',
    '   Windows: Documents\\Zwift\\Workouts\\<твій Zwift ID>\\',
    '   macOS:   ~/Documents/Zwift/Workouts/<твій Zwift ID>/',
    '3. Перезапусти Zwift → Workouts → Custom Workouts.',
    '',
    ...workouts.map((w) => `${w.day}: ${w.workout.name}`),
  ].join('\n');
  const zip = await zipPlan(workouts, readme);
  await bot.api.sendDocument(chatId, new InputFile(zip, `${fileBase}.zip`), { caption: `${workouts.length} тренувань .zwo → Documents/Zwift/Workouts/<ZwiftID>/` });
}

const CAPTION_LIMIT = 1024;

/** Photo with HTML caption; if the caption is too long, the overflow goes into a follow-up message. */
export async function sendPhotoCaptioned(png: Buffer, name: string, caption: string, overflow?: string) {
  const full = overflow ? `${caption}\n\n${overflow}` : caption;
  const fits = stripTags(full).length <= CAPTION_LIMIT;
  const cap = fits ? full : caption;
  const file = () => new InputFile(png, `${name}.png`);
  try {
    await bot.api.sendPhoto(chatId, file(), { caption: cap, parse_mode: 'HTML' });
  } catch {
    await bot.api.sendPhoto(chatId, file(), { caption: stripTags(cap).slice(0, CAPTION_LIMIT) });
  }
  if (!fits && overflow) await sendText(overflow);
}

/** Sends agent text + any generated workouts. */
export async function deliver(res: AgentResult, zipName = 'workouts') {
  await sendText(res.text);
  await sendWorkouts(res.outputs.workouts, zipName);
}

/** Keeps "typing…" visible during long operations. */
export async function withTyping<T>(fn: () => Promise<T>, action: 'typing' | 'upload_photo' | 'upload_document' = 'typing'): Promise<T> {
  const tick = () => bot.api.sendChatAction(chatId, action).catch(() => {});
  tick();
  const t = setInterval(tick, 4500);
  try {
    return await fn();
  } finally {
    clearInterval(t);
  }
}

/** Serialize heavy jobs (Claude / Garmin) so they don't overlap. */
let chain: Promise<unknown> = Promise.resolve();
export function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

/** Wraps a command handler: queue + typing + error reporting. */
export function handler(fn: (ctx: Context, arg: string) => Promise<void>, action?: 'typing' | 'upload_photo' | 'upload_document') {
  return async (ctx: Context) => {
    const arg = (typeof ctx.match === 'string' ? ctx.match : '').trim();
    try {
      await enqueue(() => withTyping(() => fn(ctx, arg), action));
    } catch (e) {
      console.error(e);
      await sendText(`⚠️ Помилка: <code>${String((e as Error).message).replace(/[<>&]/g, '')}</code>`);
    }
  };
}
