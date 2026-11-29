/**
 * Unofficial Zwift API. May break when Zwift changes things — every caller must tolerate errors.
 */
import { config } from '../config.js';

const AUTH_URL = 'https://secure.zwift.com/auth/realms/zwift/protocol/openid-connect/token';
const API = 'https://us-or-rly101.zwift.com';
const CLIENT_ID = 'Zwift Game Client';

interface Token {
  access: string;
  refresh: string;
  expiresAt: number;
  refreshExpiresAt: number;
}
let token: Token | null = null;

async function requestToken(body: Record<string, string>): Promise<Token> {
  const res = await fetch(AUTH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...body }),
  });
  if (!res.ok) throw new Error(`Zwift auth ${res.status}`);
  const j = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number; refresh_expires_in: number };
  const now = Date.now();
  return {
    access: j.access_token,
    refresh: j.refresh_token,
    expiresAt: now + (j.expires_in - 60) * 1000,
    refreshExpiresAt: now + (j.refresh_expires_in - 60) * 1000,
  };
}

export const zwiftEnabled = () => !!(config.ZWIFT_USERNAME && config.ZWIFT_PASSWORD);

async function accessToken(): Promise<string | null> {
  if (!zwiftEnabled()) return null;
  const now = Date.now();
  if (token && token.expiresAt > now) return token.access;
  if (token && token.refreshExpiresAt > now) {
    try {
      token = await requestToken({ grant_type: 'refresh_token', refresh_token: token.refresh });
      return token.access;
    } catch {
      token = null;
    }
  }
  token = await requestToken({ grant_type: 'password', username: config.ZWIFT_USERNAME!, password: config.ZWIFT_PASSWORD! });
  return token.access;
}

async function get<T>(path: string, auth = true, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': 'CNL/3.44.0 (Darwin Kernel 23.2.0) zwift/1.0.122968 curl/8.4.0' };
  if (auth) {
    const t = await accessToken();
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${path}`, { headers, method: init.method ?? 'GET', body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  if (!res.ok) throw new Error(`Zwift ${path} → ${res.status}`);
  return (await res.json()) as T;
}

export interface ZwiftSubgroup {
  id: number;
  label?: number;
  subgroupLabel?: string; // A/B/C/D/E
  rangeAccessLabel?: string;
  durationInSeconds?: number;
  distanceInMeters?: number;
  laps?: number;
  routeId?: number;
  totalEntrantCount?: number;
}
export interface ZwiftEvent {
  id: number;
  name: string;
  description?: string;
  eventStart: string;
  eventType: string; // RACE | GROUP_RIDE | GROUP_WORKOUT | TIME_TRIAL | ...
  sport: string;
  distanceInMeters?: number;
  durationInSeconds?: number;
  laps?: number;
  routeId?: number;
  mapId?: number;
  cullingType?: string;
  categoryEnforcement?: boolean;
  totalEntrantCount?: number;
  tags?: string[];
  eventSubgroups?: ZwiftSubgroup[];
}

export interface ZwiftProfile {
  id: number;
  firstName?: string;
  ftp?: number;
  weight?: number; // grams
  height?: number;
  competitionMetrics?: { racingScore?: number; category?: string; categoryWomen?: string };
  totalDistance?: number;
  totalExperiencePoints?: number;
  achievementLevel?: number;
}

export async function getProfile(): Promise<ZwiftProfile> {
  return get<ZwiftProfile>('/api/profiles/me');
}

/**
 * Public endpoint only covers ~the next 10 hours (max 200 events).
 * For longer windows use the authenticated search (needs Zwift login), falling back to public.
 */
export async function getUpcomingEvents(withinHours = 48): Promise<ZwiftEvent[]> {
  let evs: ZwiftEvent[] | null = null;
  if (zwiftEnabled() && withinHours > 10) {
    try {
      const now = Date.now();
      evs = await get<ZwiftEvent[]>('/api/events/search?use_subgroup_time=true&limit=1000', true, {
        method: 'POST',
        body: { eventStartsAfter: now - 15 * 60_000, eventStartsBefore: now + withinHours * 3600_000 },
      });
    } catch (e) {
      console.warn('[zwift] search failed, using public endpoint:', (e as Error).message);
    }
  }
  evs ??= await get<ZwiftEvent[]>('/api/public/events/upcoming', false);
  return evs.filter((e) => e.sport === 'CYCLING');
}

export async function getEvent(id: number): Promise<ZwiftEvent> {
  return get<ZwiftEvent>(`/api/events/${id}`);
}

export interface EventFilter {
  type?: 'race' | 'group' | 'ride' | 'workout' | 'tt';
  withinHours?: number;
  category?: string; // A..E — keep events having that subgroup
}

const typeMap: Record<NonNullable<EventFilter['type']>, string[]> = {
  race: ['RACE'],
  tt: ['TIME_TRIAL'],
  group: ['GROUP_RIDE'],
  ride: ['GROUP_RIDE'],
  workout: ['GROUP_WORKOUT'],
};

export async function findEvents(f: EventFilter = {}): Promise<ZwiftEvent[]> {
  const now = Date.now();
  const until = now + (f.withinHours ?? 48) * 3600_000;
  const evs = await getUpcomingEvents(f.withinHours ?? 48);
  return evs
    .filter((e) => {
      const t = Date.parse(e.eventStart);
      if (t < now || t > until) return false;
      if (f.type && !typeMap[f.type].includes(e.eventType)) return false;
      if (f.category && e.eventSubgroups?.length && !e.eventSubgroups.some((s) => s.subgroupLabel === f.category)) return false;
      return true;
    })
    .sort((a, b) => Date.parse(a.eventStart) - Date.parse(b.eventStart));
}

/** Compact representation for LLM context. */
export function compactEvent(e: ZwiftEvent) {
  return {
    id: e.id,
    name: e.name,
    start: e.eventStart,
    type: e.eventType,
    distance_km: e.distanceInMeters ? +(e.distanceInMeters / 1000).toFixed(1) : undefined,
    duration_min: e.durationInSeconds ? Math.round(e.durationInSeconds / 60) : undefined,
    laps: e.laps || undefined,
    routeId: e.routeId,
    categories: e.eventSubgroups?.map((s) => s.subgroupLabel).filter(Boolean),
    entrants: e.totalEntrantCount,
    tags: e.tags?.slice(0, 8),
  };
}
