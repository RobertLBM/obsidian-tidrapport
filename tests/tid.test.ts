import { describe, it, expect } from 'vitest';
import { parseTid, formatTid } from '../src/tid';

describe('parseTid', () => {
  it.each([['2', 2], ['0,5', 0.5], ['1,5', 1.5], ['24', 24], [' 1,5 ', 1.5], ['1,50', 1.5]])(
    'godtar %s', (raw, value) => expect(parseTid(raw)).toEqual({ ok: true, value }));
  it('tomt ger null', () => expect(parseTid('  ')).toEqual({ ok: true, value: null }));
  it.each([
    ['1.5', 'Använd kommatecken som decimaltecken, t.ex. 1,5'],
    ['abc', 'Ange tid i timmar, t.ex. 2 eller 1,5'],
    ['-1', 'Ange tid i timmar, t.ex. 2 eller 1,5'],
    ['1,', 'Ange tid i timmar, t.ex. 2 eller 1,5'],
    ['0', 'Tiden måste vara större än 0'],
    ['24,5', 'Högst 24 timmar per post'],
    ['1,25', 'Bara hel- och halvtimmar'],
  ])('nekar %s', (raw, error) => expect(parseTid(raw)).toEqual({ ok: false, error }));
});

describe('formatTid', () => {
  it.each([[2, '2'], [0.5, '0,5'], [1.5, '1,5'], [24, '24']])(
    '%s → %s', (v, s) => expect(formatTid(v)).toBe(s));
});
