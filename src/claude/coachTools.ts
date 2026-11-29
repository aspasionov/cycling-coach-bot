import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { repo } from '../db/repo.js';
import { compactEvent, findEvents, getEvent, getProfile, zwiftEnabled } from '../zwift/api.js';
import { estimateTss, workoutDurationS, workoutSchema } from '../zwo/builder.js';
import type { PlannedWorkout } from '../zwo/zip.js';

const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data) }] });
const fail = (msg: string) => ({ content: [{ type: 'text' as const, text: msg }], isError: true });

/** Per-run collector: tools push outputs here, bot sends them after the run. */
export const planDaySchema = z.object({
  date: z.string().describe('YYYY-MM-DD'),
  kind: z.enum(['workout', 'event', 'outdoor', 'rest']),
  title: z.string().max(80),
  minutes: z.number().int().min(0).max(600),
  tss: z.number().min(0).max(400),
  goal: z.string().max(200).optional().describe('мета сесії'),
  event_id: z.number().int().optional(),
  event_start_local: z.string().optional().describe('HH:MM in athlete timezone'),
});
export type PlanDay = z.infer<typeof planDaySchema>;

export interface RunOutputs {
  workouts: PlannedWorkout[];
  plan?: PlanDay[];
}

export function coachServer(out: RunOutputs) {
  return createSdkMcpServer({
    name: 'coach',
    version: '1.0.0',
    tools: [
      tool(
        'zwift_events',
        'Upcoming Zwift cycling events (unofficial API). Times are UTC ISO — convert to athlete timezone.',
        {
          type: z.enum(['race', 'group', 'ride', 'workout', 'tt']).optional(),
          within_hours: z.number().int().min(1).max(168).optional().describe('default 48'),
          category: z.enum(['A', 'B', 'C', 'D', 'E']).optional(),
          limit: z.number().int().min(1).max(60).optional().describe('default 25'),
        },
        async (a) => {
          try {
            const evs = await findEvents({ type: a.type, withinHours: a.within_hours, category: a.category });
            return ok(evs.slice(0, a.limit ?? 25).map(compactEvent));
          } catch (e) {
            return fail(`Zwift недоступний: ${(e as Error).message}`);
          }
        },
      ),
      tool('zwift_event', 'Full details for one Zwift event (description, subgroups, route).', { id: z.number().int() }, async ({ id }) => {
        try {
          const e = await getEvent(id);
          return ok({ ...compactEvent(e), description: e.description?.slice(0, 2000), subgroups: e.eventSubgroups });
        } catch (e) {
          return fail(`Zwift недоступний: ${(e as Error).message}`);
        }
      }),
      tool('zwift_profile', "Athlete's Zwift profile: zFTP, weight, racing score/category.", {}, async () => {
        if (!zwiftEnabled()) return fail('Zwift логін не налаштований');
        try {
          const p = await getProfile();
          const cat = p.competitionMetrics?.category;
          repo.updateProfile({ zwiftId: p.id, zwiftCategory: cat });
          return ok({ id: p.id, ftp: p.ftp, weight_kg: p.weight ? p.weight / 1000 : undefined, racing_score: p.competitionMetrics?.racingScore, category: cat });
        } catch (e) {
          return fail(`Zwift недоступний: ${(e as Error).message}`);
        }
      }),
      tool(
        'build_workouts',
        'Create Zwift .zwo workouts. They are zipped and sent to the athlete after your reply. Power = fraction of FTP. Durations in seconds. Add short motivating textevents (offset seconds from step start) in Ukrainian.',
        { workouts: z.array(z.object({ day: z.string().describe('YYYY-MM-DD'), workout: workoutSchema })).min(1).max(14) },
        async ({ workouts }) => {
          out.workouts.push(...workouts);
          return ok(workouts.map((w) => ({ day: w.day, name: w.workout.name, minutes: Math.round(workoutDurationS(w.workout) / 60), est_tss: estimateTss(w.workout) })));
        },
      ),
      tool(
        'submit_plan',
        'Submit the full weekly plan: exactly one entry per day (7 days), including rest days and Zwift events. Used to draw charts. Call once, after build_workouts.',
        { days: z.array(planDaySchema).min(1).max(14) },
        async ({ days }) => {
          out.plan = days;
          return ok({ days: days.length, total_tss: Math.round(days.reduce((s, d) => s + d.tss, 0)), total_minutes: days.reduce((s, d) => s + d.minutes, 0) });
        },
      ),
      tool('save_note', 'Persist a durable fact/observation about the athlete for future context.', { kind: z.enum(['analysis', 'fact', 'preference', 'injury', 'plan']), text: z.string().max(600), activity_id: z.number().int().optional() }, async (a) => {
        repo.addNote(a.kind, a.text, a.activity_id);
        return ok('saved');
      }),
      tool('set_ftp', 'Update FTP (and optionally weight) in the profile. Only after athlete confirmation or a clear test result.', { ftp: z.number().int().min(80).max(600), weight_kg: z.number().min(35).max(150).optional() }, async (a) => {
        return ok(repo.updateProfile({ ftp: a.ftp, ...(a.weight_kg ? { weight: a.weight_kg } : {}) }));
      }),
      tool('add_goal', 'Add a training goal.', { text: z.string().max(300), target_date: z.string().optional().describe('YYYY-MM-DD') }, async (a) => {
        repo.addGoal(a.text, a.target_date);
        return ok(repo.activeGoals());
      }),
    ],
  });
}
