export interface PmcPoint {
  date: string; // YYYY-MM-DD
  tss: number;
  ctl: number; // fitness, 42d EWMA
  atl: number; // fatigue, 7d EWMA
  tsb: number; // form = yesterday's CTL - ATL
}

/** TSS from power. durationS in seconds. */
export function computeTss(durationS: number, np: number, ftp: number): { tss: number; if: number } {
  const intensity = np / ftp;
  return { tss: ((durationS * np * intensity) / (ftp * 3600)) * 100, if: intensity };
}

/** hrTSS fallback (TRIMP-like, LTHR based) when there is no power. */
export function computeHrTss(durationS: number, avgHr: number, lthr: number): number {
  const ratio = avgHr / lthr;
  return (durationS / 3600) * ratio * ratio * 100;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Builds a continuous daily PMC series from per-day TSS, from first day until `until`. */
export function buildPmc(dailyTss: Map<string, number>, until: string, ctlDays = 42, atlDays = 7): PmcPoint[] {
  if (dailyTss.size === 0) return [];
  const start = [...dailyTss.keys()].sort()[0];
  const kCtl = 1 - Math.exp(-1 / ctlDays);
  const kAtl = 1 - Math.exp(-1 / atlDays);
  const out: PmcPoint[] = [];
  let ctl = 0;
  let atl = 0;
  for (let d = start; d <= until; d = addDays(d, 1)) {
    const tss = dailyTss.get(d) ?? 0;
    const tsb = ctl - atl;
    ctl += (tss - ctl) * kCtl;
    atl += (tss - atl) * kAtl;
    out.push({ date: d, tss, ctl, atl, tsb });
  }
  return out;
}

/** Garmin 7 power zones: Z5 floor ≈ 106% FTP, Z4 floor ≈ 91% FTP. */
export function ftpFromPowerZones(zones: { zoneNumber: number; zoneLowBoundary: number }[]): number | undefined {
  const z5 = zones.find((z) => z.zoneNumber === 5)?.zoneLowBoundary;
  const z4 = zones.find((z) => z.zoneNumber === 4)?.zoneLowBoundary;
  if (z5) return Math.round(z5 / 1.06);
  if (z4) return Math.round(z4 / 0.91);
  return undefined;
}

export const COGGAN_ZONES = [
  { n: 1, name: 'Active Recovery', lo: 0, hi: 0.55 },
  { n: 2, name: 'Endurance', lo: 0.55, hi: 0.75 },
  { n: 3, name: 'Tempo', lo: 0.75, hi: 0.9 },
  { n: 4, name: 'Threshold', lo: 0.9, hi: 1.05 },
  { n: 5, name: 'VO2max', lo: 1.05, hi: 1.2 },
  { n: 6, name: 'Anaerobic', lo: 1.2, hi: 1.5 },
  { n: 7, name: 'Neuromuscular', lo: 1.5, hi: Infinity },
];

export const powerZones = (ftp: number) =>
  COGGAN_ZONES.map((z) => ({ ...z, loW: Math.round(z.lo * ftp), hiW: Number.isFinite(z.hi) ? Math.round(z.hi * ftp) - 1 : null }));

/** Continues a PMC series with planned daily TSS (dates must follow `last.date`; gaps count as 0). */
export function projectPmc(last: PmcPoint, planned: Map<string, number>, until: string, ctlDays = 42, atlDays = 7): PmcPoint[] {
  const kCtl = 1 - Math.exp(-1 / ctlDays);
  const kAtl = 1 - Math.exp(-1 / atlDays);
  const out: PmcPoint[] = [];
  let { ctl, atl } = last;
  for (let d = addDays(last.date, 1); d <= until; d = addDays(d, 1)) {
    const tss = planned.get(d) ?? 0;
    const tsb = ctl - atl;
    ctl += (tss - ctl) * kCtl;
    atl += (tss - atl) * kAtl;
    out.push({ date: d, tss, ctl, atl, tsb });
  }
  return out;
}
