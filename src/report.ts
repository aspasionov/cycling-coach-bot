import { runAgent, type AgentResult } from './claude/agent.js';
import { sendPhotoCaptioned, sendText, sendWorkouts } from './bot/telegram.js';

export interface ChartInfo { title: string; howTo: string }
export interface ReportImage { name: string; png: Buffer }

export interface ReportOptions {
  /** Charts that can only be drawn from Claude's tool outputs (e.g. the weekly plan). */
  late?: { names: string[]; build: (res: AgentResult) => Promise<ReportImage[]> };
  /** First line of the header message, e.g. "📊 Підсумок за тиждень". */
  heading: string;
  images: ReportImage[];
  info: Record<string, ChartInfo>;
  /** Task description + data for Claude. */
  task: string;
  /** What the header should contain. */
  headerHint: string;
  /** Extra JSON keys (beyond header + per-chart) → [title shown in Telegram, hint for Claude]. */
  extra: Record<string, [string, string]>;
  maxTurns?: number;
  zipName?: string;
}

const extractJson = (text: string): Record<string, string> => {
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    return {};
  }
};

/** Header message → one captioned photo per chart → extra sections. Claude fills all texts as JSON. */
export async function sendReport(o: ReportOptions): Promise<AgentResult> {
  const names = [...o.images.map((i) => i.name), ...(o.late?.names ?? [])];
  const keys = [
    `  "header": "${o.headerHint}"`,
    ...names.map((n) => `  "${n}": "коментар саме до графіка «${o.info[n]?.title ?? n}»: що на ньому видно і що це означає для атлета. До 350 символів"`),
    ...Object.entries(o.extra).map(([k, [, hint]]) => `  "${k}": "${hint}"`),
  ];
  const res = await runAgent(
    `${o.task}

Атлет отримає графіки: ${names.join(', ') || '(немає)'}.
Твоя фінальна відповідь — ЛИШЕ JSON (без \`\`\`, без тексту до чи після):
{
${keys.join(',\n')}
}
У значеннях можна <b>, <i>, <code>; переноси рядків — \\n; списки — "• ".`,
    { maxTurns: o.maxTurns ?? 10 },
  );

  const images = [...o.images, ...(o.late ? await o.late.build(res).catch((e) => (console.error('[report] late charts', e), [])) : [])];
  const parsed = extractJson(res.text);
  if (!Object.keys(parsed).length) {
    // model ignored the format — still deliver everything
    for (const img of images) {
      const info = o.info[img.name];
      await sendPhotoCaptioned(img.png, img.name, `<b>${info?.title ?? img.name}</b>`, info?.howTo ? `<i>Як читати:</i> ${info.howTo}` : undefined);
    }
    await sendText(res.text);
  } else {
    await sendText(`${o.heading}${parsed.header ? `\n${parsed.header}` : ''}`);
    for (const [i, img] of images.entries()) {
      const info = o.info[img.name] ?? { title: img.name, howTo: '' };
      const comment = parsed[img.name];
      await sendPhotoCaptioned(
        img.png,
        img.name,
        `<b>${i + 1}/${images.length} · ${info.title}</b>${comment ? `\n\n${comment}` : ''}`,
        info.howTo ? `<i>Як читати:</i> ${info.howTo}` : undefined,
      );
    }
    for (const [k, [title]] of Object.entries(o.extra)) {
      if (parsed[k]) await sendText(`${title}\n${parsed[k]}`);
    }
  }
  await sendWorkouts(res.outputs.workouts, o.zipName ?? 'workouts');
  return res;
}
