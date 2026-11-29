import { db } from './index.js';

export interface Activity {
  id: number;
  start_time: string;
  type: string;
  name: string | null;
  distance_m: number | null;
  duration_s: number | null;
  elevation_m: number | null;
  avg_power: number | null;
  np: number | null;
  max_power: number | null;
  tss: number | null;
  intensity_factor: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_cadence: number | null;
  calories: number | null;
  power_curve: string | null;
  power_zones_s: string | null;
  hr_zones_s: string | null;
  raw: string | null;
  analyzed: number;
}

export interface Profile {
  ftp?: number;
  weight?: number;
  maxHr?: number;
  lthr?: number;
  zwiftCategory?: string;
  zwiftId?: number;
}

export interface Settings {
  briefingTime: string; // HH:MM
  briefingEnabled: boolean;
  weeklyHours: number;
  trainingDays: string; // free text, e.g. "Пн, Ср, Пт, Сб"
  environment: 'indoor' | 'outdoor' | 'mixed';
}

const defaultSettings: Settings = {
  briefingTime: '07:30',
  briefingEnabled: true,
  weeklyHours: 6,
  trainingDays: 'будь-які',
  environment: 'mixed',
};

function getKv<T>(key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? { ...fallback, ...JSON.parse(row.value) } : fallback;
}
function setKv(key: string, value: unknown) {
  db.prepare('INSERT INTO kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

export const repo = {
  getProfile: () => getKv<Profile>('profile', {}),
  updateProfile(patch: Partial<Profile>) {
    const next = { ...repo.getProfile(), ...patch };
    setKv('profile', next);
    if (patch.ftp) {
      db.prepare('INSERT OR REPLACE INTO ftp_history(date, ftp, weight, source) VALUES(date(\'now\'), ?, ?, ?)').run(patch.ftp, next.weight ?? null, 'profile');
    }
    return next;
  },
  getSettings: () => getKv<Settings>('settings', defaultSettings),
  updateSettings(patch: Partial<Settings>) {
    const next = { ...repo.getSettings(), ...patch };
    setKv('settings', next);
    return next;
  },
  getValue: (key: string) => getKv<{ v?: string }>(key, {}).v,
  setValue: (key: string, v: string) => setKv(key, { v }),
  getChatSession: () => getKv<{ id?: string }>('chat_session', {}).id,
  setChatSession: (id: string | undefined) => setKv('chat_session', { id }),

  upsertActivity(a: Omit<Activity, 'analyzed'>) {
    db.prepare(`INSERT INTO activities (id, start_time, type, name, distance_m, duration_s, elevation_m, avg_power, np, max_power, tss,
        intensity_factor, avg_hr, max_hr, avg_cadence, calories, power_curve, power_zones_s, hr_zones_s, raw)
      VALUES (@id, @start_time, @type, @name, @distance_m, @duration_s, @elevation_m, @avg_power, @np, @max_power, @tss,
        @intensity_factor, @avg_hr, @max_hr, @avg_cadence, @calories, @power_curve, @power_zones_s, @hr_zones_s, @raw)
      ON CONFLICT(id) DO UPDATE SET start_time=excluded.start_time, type=excluded.type, name=excluded.name,
        distance_m=excluded.distance_m, duration_s=excluded.duration_s, elevation_m=excluded.elevation_m,
        avg_power=excluded.avg_power, np=excluded.np, max_power=excluded.max_power, tss=excluded.tss,
        intensity_factor=excluded.intensity_factor, avg_hr=excluded.avg_hr, max_hr=excluded.max_hr,
        avg_cadence=excluded.avg_cadence, calories=excluded.calories,
        power_curve=COALESCE(excluded.power_curve, activities.power_curve),
        power_zones_s=COALESCE(excluded.power_zones_s, activities.power_zones_s),
        hr_zones_s=COALESCE(excluded.hr_zones_s, activities.hr_zones_s), raw=excluded.raw`).run(a);
  },
  hasActivity: (id: number) => !!db.prepare('SELECT 1 FROM activities WHERE id = ?').get(id),
  markAnalyzed: (id: number) => db.prepare('UPDATE activities SET analyzed = 1 WHERE id = ?').run(id),
  activitiesBetween: (fromIso: string, toIso: string) =>
    db.prepare('SELECT * FROM activities WHERE start_time >= ? AND start_time < ? ORDER BY start_time').all(fromIso, toIso) as Activity[],
  allActivities: () => db.prepare('SELECT * FROM activities ORDER BY start_time').all() as Activity[],
  latestActivities: (n: number) => db.prepare('SELECT * FROM activities ORDER BY start_time DESC LIMIT ?').all(n) as Activity[],

  ftpHistory: () => db.prepare('SELECT * FROM ftp_history ORDER BY date').all() as { date: string; ftp: number; weight: number | null; source: string }[],

  activeGoals: () => db.prepare('SELECT * FROM goals WHERE active = 1 ORDER BY id').all() as { id: number; text: string; target_date: string | null }[],
  addGoal: (text: string, targetDate?: string) => db.prepare('INSERT INTO goals(text, target_date) VALUES(?, ?)').run(text, targetDate ?? null),
  closeGoal: (id: number) => db.prepare('UPDATE goals SET active = 0 WHERE id = ?').run(id),

  addNote: (kind: string, text: string, activityId?: number) =>
    db.prepare('INSERT INTO notes(kind, text, activity_id) VALUES(?, ?, ?)').run(kind, text, activityId ?? null),
  recentNotes: (n: number) =>
    db.prepare('SELECT * FROM notes ORDER BY id DESC LIMIT ?').all(n) as { kind: string; text: string; activity_id: number | null; created_at: string }[],
};
