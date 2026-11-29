import { describe, expect, it } from 'vitest';
import { buildPmc, computeTss, ftpFromPowerZones } from '../src/metrics/pmc.js';

describe('metrics', () => {
  it('1h at FTP = 100 TSS', () => {
    const r = computeTss(3600, 250, 250);
    expect(r.tss).toBeCloseTo(100);
    expect(r.if).toBe(1);
  });

  it('constant load converges CTL to daily TSS', () => {
    const m = new Map<string, number>();
    for (let i = 0; i < 400; i++) m.set(new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), 60);
    const last = buildPmc(m, '2026-02-04').at(-1)!;
    expect(last.ctl).toBeCloseTo(60, 0);
    expect(last.atl).toBeCloseTo(60, 0);
  });

  it('fills rest days with zero and TSB uses previous day', () => {
    const p = buildPmc(new Map([['2026-01-01', 100]]), '2026-01-03');
    expect(p).toHaveLength(3);
    expect(p[0].tsb).toBe(0);
    expect(p[1].tss).toBe(0);
    expect(p[1].tsb).toBeLessThan(0);
  });

  it('derives FTP from Garmin power zones', () => {
    expect(ftpFromPowerZones([{ zoneNumber: 4, zoneLowBoundary: 180 }, { zoneNumber: 5, zoneLowBoundary: 210 }])).toBe(198);
  });
});
