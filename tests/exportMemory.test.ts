import { describe, it, expect } from 'vitest';
import type { ExporteradCell, ExporteradVecka, Settings } from '../src/model';
import { DEFAULT_SETTINGS, mergeSettings } from '../src/registry';
import { cellKey, exportedWeek, MAX_VECKOR, rememberExport, sanitizeExporterat } from '../src/exportMemory';
import { addDays } from '../src/dates';

const MON = '2026-11-16'; // vecka 47
const C = (datum: string, h: number, kommentar = 'Ärendehantering', projekt = '1547-100', aktivitet = 'PROJEKTL_D'): ExporteradCell =>
  ({ datum, projekt, aktivitet, kommentar, h });
const withWeeks = (exporterat: ExporteradVecka[]): Settings => ({ ...DEFAULT_SETTINGS, exporterat });

describe('cellKey', () => {
  it('trimmar kommentaren men skiljer på versaler', () => {
    expect(cellKey('1321', 'UTVBUG_I', ' PR ')).toBe(cellKey('1321', 'UTVBUG_I', 'PR'));
    expect(cellKey('1321', 'UTVBUG_I', 'pr')).not.toBe(cellKey('1321', 'UTVBUG_I', 'PR'));
  });
});

describe('exportedWeek', () => {
  it('hittar veckan via måndagen för vilken dag som helst i veckan', () => {
    const v = { mandag: MON, senast: '2026-11-18T12:38', celler: [C(MON, 2)] };
    expect(exportedWeek(withWeeks([v]), '2026-11-22')).toEqual(v);
    expect(exportedWeek(withWeeks([v]), '2026-11-23')).toBeNull();
  });

  it('vecka över årsskiftet hittas via måndagen', () => {
    const v = { mandag: '2026-12-28', senast: '2027-01-02T10:00', celler: [C('2027-01-01', 1)] };
    expect(exportedWeek(withWeeks([v]), '2027-01-03')).toEqual(v);
  });
});

describe('rememberExport', () => {
  it('skapar veckan med tidsstämpel', () => {
    const next = rememberExport(DEFAULT_SETTINGS, '2026-11-17', [C(MON, 2)], MON, '2026-11-18T12:38');
    expect(next.exporterat).toEqual([{ mandag: MON, senast: '2026-11-18T12:38', celler: [C(MON, 2)] }]);
    expect(DEFAULT_SETTINGS.exporterat).toEqual([]);
  });

  it('dagarna från startdagen får rapportens tid, även lägre och borttagen, och tidigare dagar står kvar', () => {
    const s = withWeeks([{ mandag: MON, senast: 'x', celler: [C(MON, 2), C('2026-11-18', 6), C('2026-11-19', 3)] }]);
    const next = rememberExport(s, MON, [C('2026-11-18', 4), C('2026-11-18', 1, 'Kodgranskning')], '2026-11-18', 'y');
    expect(next.exporterat[0]).toEqual({
      mandag: MON, senast: 'y', celler: [C(MON, 2), C('2026-11-18', 4), C('2026-11-18', 1, 'Kodgranskning')],
    });
    expect(s.exporterat[0].celler).toEqual([C(MON, 2), C('2026-11-18', 6), C('2026-11-19', 3)]);
  });

  it('samma nyckel med blanksteg i kommentaren summeras', () => {
    const next = rememberExport(DEFAULT_SETTINGS, MON, [C(MON, 1, 'PR'), C(MON, 1, ' PR ')], MON, 'y');
    expect(next.exporterat[0].celler).toEqual([C(MON, 2, 'PR')]);
  });

  it('behåller bara de tio senast exporterade veckorna', () => {
    const weeks = Array.from({ length: MAX_VECKOR }, (_, i) => ({
      mandag: addDays(MON, -7 * (i + 1)), senast: `2026-10-${String(10 + i).padStart(2, '0')}T10:00`, celler: [],
    }));
    const next = rememberExport(withWeeks(weeks), MON, [C(MON, 1)], MON, '2026-11-18T12:00');
    expect(next.exporterat).toHaveLength(MAX_VECKOR);
    expect(next.exporterat.some((v) => v.mandag === MON)).toBe(true);
    // Den med äldst `senast` (2026-10-10) är borta.
    expect(next.exporterat.some((v) => v.mandag === addDays(MON, -7))).toBe(false);
  });
});

describe('sanitizeExporterat', () => {
  it('ger tom lista för annat än en lista', () => {
    expect(sanitizeExporterat(undefined)).toEqual([]);
    expect(sanitizeExporterat({})).toEqual([]);
  });

  it('tar bort trasiga veckor och celler och trimmar kommentaren', () => {
    const out = sanitizeExporterat([
      { mandag: '2026-11-17', senast: 'x', celler: [] }, // inte en måndag
      { mandag: 'igår', senast: 'x', celler: [] },
      'skräp',
      {
        mandag: MON,
        senast: '2026-11-18T12:38',
        celler: [
          C(MON, 2, ' PR '),
          C('2026-11-23', 1), // nästa vecka
          C(MON, 0),
          { ...C(MON, 1), h: '1' },
          C(MON, 1, 'X', ''),
          C(MON, 1, 'X', '1321', ''),
          { ...C(MON, 1), kommentar: 5 },
          null,
        ],
      },
      { mandag: '2026-11-09', celler: 'x' },
    ]);
    expect(out).toEqual([
      { mandag: MON, senast: '2026-11-18T12:38', celler: [C(MON, 2, 'PR')] },
      { mandag: '2026-11-09', senast: '', celler: [] },
    ]);
  });

  it('mergeSettings utan fältet ger tom lista, och kopian är djup', () => {
    expect(mergeSettings(undefined).exporterat).toEqual([]);
    const loaded = { exporterat: [{ mandag: MON, senast: 'x', celler: [C(MON, 1)] }] };
    const s = mergeSettings(loaded);
    s.exporterat[0].celler[0].h = 9;
    expect(loaded.exporterat[0].celler[0].h).toBe(1);
  });
});
