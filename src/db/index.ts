import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from '../config.js';

mkdirSync(dirname(config.DB_PATH), { recursive: true });
export const db = new Database(config.DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY,
  start_time TEXT NOT NULL,          -- ISO local
  type TEXT NOT NULL,
  name TEXT,
  distance_m REAL, duration_s REAL, elevation_m REAL,
  avg_power REAL, np REAL, max_power REAL, tss REAL, intensity_factor REAL,
  avg_hr REAL, max_hr REAL, avg_cadence REAL, calories REAL,
  power_curve TEXT,                  -- JSON {seconds: watts}
  power_zones_s TEXT, hr_zones_s TEXT, -- JSON arrays of seconds per zone
  raw TEXT,
  analyzed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_act_start ON activities(start_time);
CREATE TABLE IF NOT EXISTS ftp_history (date TEXT PRIMARY KEY, ftp REAL NOT NULL, weight REAL, source TEXT);
CREATE TABLE IF NOT EXISTS goals (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, target_date TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, text TEXT NOT NULL, activity_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`);
