import { describe, expect, it } from 'vitest';
import { intervalsOverlap, isScheduleValid, toLocalDate, toWorkInterval } from './schedule';
import { sanitizeText } from './text';

const day = (startDate: string, startTime: string, endDate: string, endTime: string) =>
  toWorkInterval({ startDate, startTime, endDate, endTime });

describe('work intervals', () => {
  it('interprets times in Asia/Kolkata (UTC+05:30)', () => {
    const interval = day('2026-12-01', '08:00', '2026-12-01', '16:00');
    expect(interval.start.toISOString()).toBe('2026-12-01T02:30:00.000Z');
    expect(interval.end.toISOString()).toBe('2026-12-01T10:30:00.000Z');
  });

  it('treats overlapping intervals as conflicts', () => {
    const a = day('2026-12-01', '08:00', '2026-12-01', '16:00');
    const b = day('2026-12-01', '15:00', '2026-12-01', '18:00');
    expect(intervalsOverlap(a, b)).toBe(true);
    expect(intervalsOverlap(b, a)).toBe(true);
  });

  it('allows adjacent intervals (old end equals new start)', () => {
    const a = day('2026-12-01', '08:00', '2026-12-01', '12:00');
    const b = day('2026-12-01', '12:00', '2026-12-01', '16:00');
    expect(intervalsOverlap(a, b)).toBe(false);
    expect(intervalsOverlap(b, a)).toBe(false);
  });

  it('detects containment and one-minute overlaps', () => {
    const outer = day('2026-12-01', '06:00', '2026-12-03', '18:00');
    const inner = day('2026-12-02', '09:00', '2026-12-02', '10:00');
    expect(intervalsOverlap(outer, inner)).toBe(true);
    const a = day('2026-12-01', '08:00', '2026-12-01', '12:01');
    const b = day('2026-12-01', '12:00', '2026-12-01', '16:00');
    expect(intervalsOverlap(a, b)).toBe(true);
  });

  it('does not overlap on different days', () => {
    const a = day('2026-12-01', '08:00', '2026-12-01', '16:00');
    const b = day('2026-12-02', '08:00', '2026-12-02', '16:00');
    expect(intervalsOverlap(a, b)).toBe(false);
  });
});

describe('schedule validation', () => {
  it('rejects an end date before the start date', () => {
    expect(
      isScheduleValid({
        startDate: '2026-12-02',
        endDate: '2026-12-01',
        startTime: '08:00',
        endTime: '16:00',
      }),
    ).toBe(false);
  });

  it('requires a later end time on the same day', () => {
    const base = { startDate: '2026-12-01', endDate: '2026-12-01', startTime: '08:00' };
    expect(isScheduleValid({ ...base, endTime: '08:00' })).toBe(false);
    expect(isScheduleValid({ ...base, endTime: '07:00' })).toBe(false);
    expect(isScheduleValid({ ...base, endTime: '08:01' })).toBe(true);
  });

  it('allows an earlier end time on a later day', () => {
    expect(
      isScheduleValid({
        startDate: '2026-12-01',
        endDate: '2026-12-03',
        startTime: '08:00',
        endTime: '07:00',
      }),
    ).toBe(true);
  });
});

describe('local dates', () => {
  it('converts a UTC instant to the Asia/Kolkata calendar date', () => {
    expect(toLocalDate(new Date('2026-12-01T20:00:00Z'))).toBe('2026-12-02');
    expect(toLocalDate(new Date('2026-12-01T10:00:00Z'))).toBe('2026-12-01');
  });
});

describe('sanitizeText', () => {
  it('removes markup and control characters but keeps newlines', () => {
    expect(sanitizeText('  <script>alert(1)</script>Hello\u0007 world\nline2 ')).toBe(
      'alert(1)Hello world\nline2',
    );
    expect(sanitizeText('a < b > c')).toBe('a  c');
  });
});
