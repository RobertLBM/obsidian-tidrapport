import { describe, it, expect } from 'vitest';
import { todayIso, addDays, mondayOf, weekDates, isoWeek, isoWeekYear, formatDayLabel, isIsoDate, rollToToday, nowStamp, formatStamp } from '../src/dates';

describe('dates', () => {
  it('todayIso använder lokal tid', () => {
    expect(todayIso(new Date(2026, 10, 17, 0, 30))).toBe('2026-11-17');
    expect(todayIso(new Date(2026, 10, 17, 23, 59))).toBe('2026-11-17');
  });
  it('addDays', () => {
    expect(addDays('2026-11-17', 1)).toBe('2026-11-18');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-30', -1)).toBe('2026-03-29'); // sommartid
  });
  it('mondayOf / weekDates', () => {
    expect(mondayOf('2026-11-17')).toBe('2026-11-16');
    expect(mondayOf('2026-11-22')).toBe('2026-11-16');
    expect(weekDates('2026-11-17')).toEqual(['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22']);
  });
  it.each([['2026-11-17', 47], ['2025-12-29', 1], ['2026-12-31', 53], ['2027-01-01', 53], ['2027-01-04', 1]])(
    'isoWeek(%s) = %i', (d, w) => expect(isoWeek(d)).toBe(w));
  it('formatDayLabel', () => {
    expect(formatDayLabel('2026-11-17')).toBe('tis 17 nov 2026');
    expect(formatDayLabel('2026-11-16')).toBe('mån 16 nov 2026');
  });
  it('rollToToday flyttar bara en vy som visade dagens datum', () => {
    expect(rollToToday('2026-11-17', '2026-11-17', '2026-11-18')).toBe('2026-11-18');
    expect(rollToToday('2026-11-15', '2026-11-17', '2026-11-18')).toBe('2026-11-15');
    expect(rollToToday('2026-11-17', '2026-11-17', '2026-11-17')).toBe('2026-11-17');
  });
  it('isIsoDate', () => {
    expect(isIsoDate('2026-11-17')).toBe(true);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-11-17.md')).toBe(false);
  });
  it('isoWeekYear är året för veckans torsdag', () => {
    expect(isoWeekYear('2026-11-17')).toBe(2026);
    expect(isoWeekYear('2027-01-01')).toBe(2026);
    expect(isoWeekYear('2024-12-30')).toBe(2025);
  });
});

describe('tidsstämpel', () => {
  it('nowStamp ger lokal tid med minuter', () => {
    expect(nowStamp(new Date(2026, 10, 18, 9, 5))).toBe('2026-11-18T09:05');
  });

  it('formatStamp visar dag, månad och klockslag', () => {
    expect(formatStamp('2026-11-18T12:38')).toBe('18/11 kl. 12.38');
    expect(formatStamp('2026-01-05T09:05')).toBe('5/1 kl. 09.05');
    expect(formatStamp('')).toBe('');
    expect(formatStamp('igår')).toBe('');
  });
});
