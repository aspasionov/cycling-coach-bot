import { z } from 'zod';

/** Power values are fractions of FTP (0.75 = 75%). Durations in seconds. */
const text = z.object({ offset: z.number().int().min(0), message: z.string().max(200) });
const cadence = z.number().int().min(40).max(140).optional();

export const stepSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('warmup'), duration: z.number().int().positive(), powerLow: z.number(), powerHigh: z.number(), cadence, texts: z.array(text).optional() }),
  z.object({ type: z.literal('cooldown'), duration: z.number().int().positive(), powerLow: z.number(), powerHigh: z.number(), cadence, texts: z.array(text).optional() }),
  z.object({ type: z.literal('ramp'), duration: z.number().int().positive(), powerLow: z.number(), powerHigh: z.number(), cadence, texts: z.array(text).optional() }),
  z.object({ type: z.literal('steady'), duration: z.number().int().positive(), power: z.number(), cadence, texts: z.array(text).optional() }),
  z.object({
    type: z.literal('intervals'),
    repeat: z.number().int().min(1).max(50),
    onDuration: z.number().int().positive(),
    offDuration: z.number().int().positive(),
    onPower: z.number(),
    offPower: z.number(),
    cadence,
    cadenceResting: cadence,
    texts: z.array(text).optional(),
  }),
  z.object({ type: z.literal('freeride'), duration: z.number().int().positive(), texts: z.array(text).optional() }),
]);

export const workoutSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(1000).default(''),
  tags: z.array(z.string()).default([]),
  steps: z.array(stepSchema).min(1),
});

export type ZwoStep = z.infer<typeof stepSchema>;
export type ZwoWorkout = z.input<typeof workoutSchema>;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const p = (v: number) => Math.max(0, Math.min(v, 3)).toFixed(2);

function attrs(o: Record<string, string | number | undefined>) {
  return Object.entries(o)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}="${typeof v === 'string' ? esc(v) : v}"`)
    .join(' ');
}

function stepXml(s: ZwoStep): string {
  let tag: string;
  let a: Record<string, string | number | undefined>;
  switch (s.type) {
    case 'warmup':
    case 'cooldown':
    case 'ramp':
      tag = s.type === 'warmup' ? 'Warmup' : s.type === 'cooldown' ? 'Cooldown' : 'Ramp';
      a = { Duration: s.duration, PowerLow: p(s.powerLow), PowerHigh: p(s.powerHigh), Cadence: s.cadence };
      break;
    case 'steady':
      tag = 'SteadyState';
      a = { Duration: s.duration, Power: p(s.power), Cadence: s.cadence };
      break;
    case 'intervals':
      tag = 'IntervalsT';
      a = {
        Repeat: s.repeat, OnDuration: s.onDuration, OffDuration: s.offDuration,
        OnPower: p(s.onPower), OffPower: p(s.offPower), Cadence: s.cadence, CadenceResting: s.cadenceResting,
      };
      break;
    case 'freeride':
      tag = 'FreeRide';
      a = { Duration: s.duration, FlatRoad: 1 };
      break;
  }
  const texts = (s.texts ?? []).map((t) => `      <textevent ${attrs({ timeoffset: t.offset, message: t.message })}/>`);
  return texts.length ? `    <${tag} ${attrs(a)}>\n${texts.join('\n')}\n    </${tag}>` : `    <${tag} ${attrs(a)}/>`;
}

export function buildZwo(input: ZwoWorkout): string {
  const w = workoutSchema.parse(input);
  return [
    '<workout_file>',
    '  <author>Coach Bot</author>',
    `  <name>${esc(w.name)}</name>`,
    `  <description>${esc(w.description)}</description>`,
    '  <sportType>bike</sportType>',
    '  <tags>',
    ...w.tags.map((t) => `    <tag name="${esc(t)}"/>`),
    '  </tags>',
    '  <workout>',
    ...w.steps.map(stepXml),
    '  </workout>',
    '</workout_file>',
    '',
  ].join('\n');
}

export function workoutDurationS(w: ZwoWorkout): number {
  return w.steps.reduce((sum, s) => sum + (s.type === 'intervals' ? s.repeat * (s.onDuration + s.offDuration) : s.duration), 0);
}

/** Rough TSS estimate (uses step mid-power as NP proxy). */
export function estimateTss(w: ZwoWorkout): number {
  let weighted = 0;
  let total = 0;
  for (const s of w.steps) {
    const chunks: [number, number][] =
      s.type === 'intervals' ? [[s.repeat * s.onDuration, s.onPower], [s.repeat * s.offDuration, s.offPower]]
      : s.type === 'steady' ? [[s.duration, s.power]]
      : s.type === 'freeride' ? [[s.duration, 0.6]]
      : [[s.duration, (s.powerLow + s.powerHigh) / 2]];
    for (const [d, pw] of chunks) {
      weighted += d * pw ** 4;
      total += d;
    }
  }
  if (!total) return 0;
  const np = (weighted / total) ** 0.25;
  return Math.round((total * np * np) / 36);
}

export const safeFileName = (s: string) =>
  s.normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'workout';


/** "Sweet Spot 3x12" + "2026-12-01" → "01-12 Sweet Spot 3x12" (strips any date the model already added). */
export function withDate(name: string, isoDay: string): string {
  const [, mm, dd] = isoDay.split('-');
  const clean = name.replace(/^\s*\d{1,2}[.\-/]\d{1,2}(?:[.\-/]\d{2,4})?\s*[-–—·:|]*\s*/, '').trim();
  return `${dd}-${mm} ${clean}`.slice(0, 80);
}
