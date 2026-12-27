import { describe, expect, it } from 'vitest';
import { formatLeft, isAnnounced, secondsLeft } from './countdown';

describe('countdown', () => {
  const at = Date.parse('2026-12-26T10:00:00.000Z');

  it('rounds the time left up and stops at zero', () => {
    expect(secondsLeft('2026-12-26T10:04:31.200Z', at)).toBe(272);
    expect(secondsLeft('2026-12-26T09:59:00.000Z', at)).toBe(0);
    expect(secondsLeft('not a date', at)).toBe(0);
  });

  it('formats minutes and seconds', () => {
    expect(formatLeft(272)).toBe('4:32');
    expect(formatLeft(300)).toBe('5:00');
    expect(formatLeft(9)).toBe('0:09');
  });

  it('is announced each minute, then at 0:30 and 0:10', () => {
    const spoken = Array.from({ length: 301 }, (_, s) => s).filter(isAnnounced);
    expect(spoken).toEqual([10, 30, 60, 120, 180, 240, 300]);
  });
});
