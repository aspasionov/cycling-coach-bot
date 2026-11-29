import { describe, expect, it } from 'vitest';
import { buildZwo, estimateTss, workoutDurationS, safeFileName } from '../src/zwo/builder.js';

const w = {
  name: 'Sweet Spot 3x10 <test>',
  description: 'SS & cadence',
  tags: ['SS'],
  steps: [
    { type: 'warmup' as const, duration: 600, powerLow: 0.4, powerHigh: 0.75, texts: [{ offset: 0, message: 'Поїхали!' }] },
    { type: 'intervals' as const, repeat: 3, onDuration: 600, offDuration: 300, onPower: 0.9, offPower: 0.55, cadence: 90 },
    { type: 'cooldown' as const, duration: 300, powerLow: 0.6, powerHigh: 0.4 },
  ],
};

describe('zwo builder', () => {
  it('produces valid zwift xml with escaping', () => {
    const xml = buildZwo(w);
    expect(xml).toContain('<sportType>bike</sportType>');
    expect(xml).toContain('<name>Sweet Spot 3x10 &lt;test&gt;</name>');
    expect(xml).toContain('<description>SS &amp; cadence</description>');
    expect(xml).toContain('<Warmup Duration="600" PowerLow="0.40" PowerHigh="0.75">');
    expect(xml).toContain('<textevent timeoffset="0" message="Поїхали!"/>');
    expect(xml).toContain('<IntervalsT Repeat="3" OnDuration="600" OffDuration="300" OnPower="0.90" OffPower="0.55" Cadence="90"/>');
    expect(xml).toContain('<Cooldown Duration="300" PowerLow="0.60" PowerHigh="0.40"/>');
    expect(xml.match(/<workout>/g)).toHaveLength(1);
  });

  it('computes duration and plausible TSS', () => {
    expect(workoutDurationS(w)).toBe(600 + 3 * 900 + 300);
    const tss = estimateTss(w);
    expect(tss).toBeGreaterThan(50);
    expect(tss).toBeLessThan(80);
  });

  it('rejects invalid workouts', () => {
    expect(() => buildZwo({ name: 'x', steps: [] })).toThrow();
  });

  it('makes safe file names', () => {
    expect(safeFileName('VO2 5x3 / hard!')).toBe('VO2_5x3_hard');
  });
});

describe('workout naming', () => {
  it('prefixes DD-MM and does not duplicate an existing date', async () => {
    const { withDate } = await import('../src/zwo/builder.js');
    expect(withDate('Sweet Spot 3x12', '2026-12-01')).toBe('01-12 Sweet Spot 3x12');
    expect(withDate('01.12 Sweet Spot', '2026-12-01')).toBe('01-12 Sweet Spot');
    expect(withDate('1-12 — VO2', '2026-12-01')).toBe('01-12 VO2');
    expect(withDate('VO2max 5x3', '2026-11-30')).toBe('30-11 VO2max 5x3');
  });
  it('keeps the date in the file name', () => {
    expect(safeFileName('01-12 Sweet Spot 3x12')).toBe('01-12_Sweet_Spot_3x12');
  });
});
