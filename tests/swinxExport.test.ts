import { describe, it, expect } from 'vitest';
import { addPost, emptyDay, parseDay, type DayDoc } from '../src/dayTable';
import { weekDates } from '../src/dates';
import { DEFAULT_SETTINGS, setDold } from '../src/registry';
import type { Post, Settings } from '../src/model';
import { buildSwinxWeek, exportOverview, swinxCommand, swinxFileName, swinxJson, swinxPath, type ExportVal, type SwinxWeek } from '../src/swinxExport';
import { P } from './fixtures';
import { rememberExport } from '../src/exportMemory';

const S = DEFAULT_SETTINGS;
const DATE = '2026-11-18'; // onsdag vecka 47

/** Bygger veckans dagsdokument; nycklarna är veckodagens index (0 = måndag). */
function weekOf(date: string, days: Record<number, Post[]>, raw: Record<number, string> = {}): Map<string, DayDoc> {
  return new Map(weekDates(date).map((d, i) => {
    let doc = raw[i] !== undefined ? parseDay(raw[i]) : emptyDay();
    for (const p of days[i] ?? []) doc = addPost(doc, p);
    return [d, doc];
  }));
}

function ok(date: string, docs: Map<string, DayDoc>, s = S) {
  const r = buildSwinxWeek(date, docs, s);
  if (!r.ok) throw new Error(`väntade ok, fick ${JSON.stringify(r.problems)}`);
  return r;
}

function problems(date: string, docs: Map<string, DayDoc>, s = S) {
  const r = buildSwinxWeek(date, docs, s);
  if (r.ok) throw new Error('väntade fel');
  return r.problems;
}

const empty7 = () => [null, null, null, null, null, null, null];

describe('buildSwinxWeek', () => {
  it('vecka, år och dagar', () => {
    const { week } = ok(DATE, weekOf(DATE, { 0: [P('1321', 'UTVBUG_I', 2, 'Diverse PR')] }));
    expect(week.week).toBe(47);
    expect(week.year).toBe(2026);
    expect(week.days).toHaveLength(7);
    expect(week.days[0].d).toBe('Mån 16/11');
    expect(week.days[6].d).toBe('Sön 22/11');
  });

  it('samma projekt och aktivitet med olika kommentarer samma dag blir två rader', () => {
    const { week } = ok(DATE, weekOf(DATE, {
      0: [P('1547-100', 'INTMÖT_I', 1, 'Avstämning Ludvig'), P('1547-100', 'INTMÖT_I', 0.5, 'Avstämning Daniel')],
    }));
    expect(week.rows).toEqual([
      { projekt: '1547-100', aktivitet: 'INTMÖT_I', cells: [{ h: 1, text: 'Avstämning Ludvig' }, null, null, null, null, null, null] },
      { projekt: '1547-100', aktivitet: 'INTMÖT_I', cells: [{ h: 0.5, text: 'Avstämning Daniel' }, null, null, null, null, null, null] },
    ]);
  });

  it('samma kommentar flera dagar blir en rad', () => {
    const { week } = ok(DATE, weekOf(DATE, {
      0: [P('1321', 'UTVBUG_I', 2, 'Diverse PR')],
      2: [P('1321', 'UTVBUG_I', 2, 'Diverse PR')],
    }));
    expect(week.rows).toHaveLength(1);
    expect(week.rows[0].cells).toEqual([{ h: 2, text: 'Diverse PR' }, null, { h: 2, text: 'Diverse PR' }, null, null, null, null]);
  });

  it('samma kommentar två gånger samma dag summeras', () => {
    const { week } = ok(DATE, weekOf(DATE, {
      1: [P('1321', 'UTVBUG_I', 1, 'Diverse PR'), P('1321', 'UTVBUG_I', 1.5, 'Diverse PR')],
    }));
    expect(week.rows).toHaveLength(1);
    expect(week.rows[0].cells[1]).toEqual({ h: 2.5, text: 'Diverse PR' });
  });

  it('kommentaren trimmas men versaler skiljer', () => {
    const { week } = ok(DATE, weekOf(DATE, {
      0: [P('0020', 'INTMÖT_I', 1, 'Möte'), P('0020', 'INTMÖT_I', 1, ' Möte '), P('0020', 'INTMÖT_I', 1, 'möte')],
    }));
    expect(week.rows.map((r) => r.cells[0])).toEqual([{ h: 2, text: 'Möte' }, { h: 1, text: 'möte' }]);
  });

  it('raderna kommer i den ordning de först förekommer', () => {
    const { week } = ok(DATE, weekOf(DATE, {
      0: [P('1321', 'UTVBUG_I', 1, 'A'), P('1321', 'UTVBUG_I', 1, 'B')],
      1: [P('1321', 'UTVBUG_I', 1, 'C'), P('1321', 'UTVBUG_I', 1, 'A')],
    }));
    expect(week.rows.map((r) => r.cells.find((c) => c)!.text)).toEqual(['A', 'B', 'C']);
    expect(week.rows[0].cells[1]).toEqual({ h: 1, text: 'A' });
  });

  it('dold kod exporteras', () => {
    const s = setDold(S, 'aktivitet', 'UTV_F', true);
    const { week } = ok(DATE, weekOf(DATE, { 0: [P('1321', 'UTV_F', 1, 'Gammalt')] }), s);
    expect(week.rows[0].aktivitet).toBe('UTV_F');
  });

  it('post utan tid och kommentar stoppar exporten', () => {
    expect(problems(DATE, weekOf(DATE, {
      0: [P('1321', 'INTMÖT_I', null, '')],
      1: [P('1321', 'UTVBUG_I', null, 'Diverse PR'), P('0020', 'INTMÖT_I', 1, '  ')],
    }))).toEqual([
      { date: '2026-11-16', text: '1321 / INTMÖT_I saknar tid och kommentar' },
      { date: '2026-11-17', text: '1321 / UTVBUG_I saknar tid' },
      { date: '2026-11-17', text: '0020 / INTMÖT_I saknar kommentar' },
    ]);
  });

  it('rad som inte kunde läsas stoppar exporten', () => {
    const raw = [
      '| Projekt | Aktivitet | Tid | Kommentar |',
      '| --- | --- | --- | --- |',
      '| 1321 | UTVBUG_I | 1.5 | Diverse PR |',
      '',
    ].join('\r\n');
    const p = problems(DATE, weekOf(DATE, {}, { 3: raw }));
    expect(p).toHaveLength(1);
    expect(p[0].date).toBe('2026-11-19');
    expect(p[0].text).toBe('Raden kunde inte läsas: | 1321 | UTVBUG_I | 1.5 | Diverse PR |');
  });

  it('kod som saknas i registret stoppar exporten', () => {
    expect(problems(DATE, weekOf(DATE, {
      0: [P('1321-39', 'UTRED_I', 1, 'SQL-övervakning'), P('1321', 'OKÄND', 1, 'X')],
    }))).toEqual([
      { date: '2026-11-16', text: '1321-39 / UTRED_I: projektet finns inte i registret' },
      { date: '2026-11-16', text: '1321 / OKÄND: aktiviteten finns inte i registret' },
    ]);
  });

  it('mer än 24 timmar i en cell stoppar exporten', () => {
    const p = problems(DATE, weekOf(DATE, {
      4: [P('1321', 'UTVBUG_I', 24, 'Lång dag'), P('1321', 'UTVBUG_I', 1, 'Lång dag')],
    }));
    expect(p).toHaveLength(1);
    expect(p[0].date).toBe('2026-11-20');
    expect(p[0].text).toContain('25 h');
  });

  it('tom vecka stoppar exporten', () => {
    expect(problems(DATE, weekOf(DATE, {}))).toEqual([{ date: null, text: 'Veckan har inga poster att exportera' }]);
  });

  it('summa och söndagsceller', () => {
    const r = ok(DATE, weekOf(DATE, {
      0: [P('1321', 'UTVBUG_I', 2, 'A'), P('1321', 'UTVBUG_I', 0.5, 'B')],
      6: [P('1321', 'UTVBUG_I', 1, 'A'), P('0020', 'INTMÖT_I', 1, 'C')],
    }));
    expect(r.total).toBe(4.5);
    expect(r.sundayCells).toBe(2);
  });

  it('vecka över årsskiftet', () => {
    const r = ok('2027-01-01', weekOf('2027-01-01', { 4: [P('1321', 'UTVBUG_I', 1, 'Nyår')] }));
    expect(r.week.week).toBe(53);
    expect(r.week.year).toBe(2026);
    expect(r.week.days[0].d).toBe('Mån 28/12');
    expect(swinxFileName(r.week)).toBe('2026-v53-weeks.json');
  });
});

const W47: SwinxWeek = { week: 47, year: 2026, days: [], rows: [] };

describe('swinx-fil', () => {
  it('filnamn har tvåsiffrig vecka', () => {
    expect(swinxFileName(W47)).toBe('2026-v47-weeks.json');
    expect(swinxFileName({ ...W47, week: 5 })).toBe('2026-v05-weeks.json');
  });

  it('json kan läsas tillbaka', () => {
    const { week } = ok(DATE, weekOf(DATE, { 0: [P('1547-100', 'INTMÖT_I', 1.5, 'Avstämning "kund"')] }));
    const parsed = JSON.parse(swinxJson(week));
    expect(parsed).toEqual([week]);
    expect(typeof parsed[0].rows[0].cells[0].h).toBe('number');
    expect(parsed[0].rows[0].cells[0].h).toBe(1.5);
    expect(parsed[0].rows[0].cells.slice(1)).toEqual(empty7().slice(1));
  });

  it('sökväg och kommando', () => {
    for (const folder of ['C:\\Git\\tools\\swinx-fill', 'C:\\Git\\tools\\swinx-fill\\', 'C:\\Git\\tools\\swinx-fill/']) {
      expect(swinxPath(folder, 'x.json')).toBe('C:\\Git\\tools\\swinx-fill\\x.json');
    }
    expect(swinxCommand('C:\\Git\\tools\\swinx-fill', W47)).toBe(
      'powershell -ExecutionPolicy Bypass -File "C:\\Git\\tools\\swinx-fill\\swinx-fill.ps1" -Week 47 -Year 2026 ' +
      '-DataFile "C:\\Git\\tools\\swinx-fill\\2026-v47-weeks.json"',
    );
  });
});

describe('buildSwinxWeek med startdag och bara det nya', () => {
  const MON = '2026-11-16';
  const WED = '2026-11-18';
  const THU = '2026-11-19';
  const AH = (h: number, kommentar = 'Ärendehantering') => P('1547-100', 'PROJEKTL_D', h, kommentar);
  const minne = (celler: { datum: string; h: number; kommentar?: string }[]): Settings => ({
    ...S,
    exporterat: [{
      mandag: MON,
      senast: '2026-11-18T12:38',
      celler: celler.map((c) => ({ datum: c.datum, projekt: '1547-100', aktivitet: 'PROJEKTL_D', kommentar: c.kommentar ?? 'Ärendehantering', h: c.h })),
    }],
  });
  const NYTT: ExportVal = { fran: MON, baraNytt: true };
  const okV = (docs: Map<string, DayDoc>, s: Settings, val: ExportVal) => {
    const r = buildSwinxWeek(DATE, docs, s, val);
    if (!r.ok) throw new Error(`väntade ok, fick ${JSON.stringify(r.problems)}`);
    return r;
  };
  const problemsV = (docs: Map<string, DayDoc>, s: Settings, val: ExportVal) => {
    const r = buildSwinxWeek(DATE, docs, s, val);
    if (r.ok) throw new Error('väntade fel');
    return r.problems;
  };

  it('dagar före startdagen hoppas över, även om de har fel', () => {
    const r = okV(weekOf(DATE, { 0: [AH(2), P('1321', 'UTVBUG_I', null)], 2: [AH(3)] }), S, { fran: WED, baraNytt: false });
    expect(r.week.rows).toEqual([{ projekt: '1547-100', aktivitet: 'PROJEKTL_D', cells: [null, null, { h: 3, text: 'Ärendehantering' }, null, null, null, null] }]);
    expect(r.week.days.map((d) => d.off)).toEqual(['före startdagen', 'före startdagen', undefined, undefined, undefined, undefined, undefined]);
  });

  it('påfyllnad samma dag med samma kommentar exporterar bara skillnaden', () => {
    const r = okV(weekOf(DATE, { 2: [AH(6), AH(2)], 3: [AH(7)] }), minne([{ datum: WED, h: 6 }]), NYTT);
    expect(r.week.rows).toEqual([{
      projekt: '1547-100', aktivitet: 'PROJEKTL_D',
      cells: [null, null, { h: 2, text: 'Ärendehantering' }, { h: 7, text: 'Ärendehantering' }, null, null, null],
    }]);
    expect(r.total).toBe(9);
    expect(r.cells).toEqual([
      { datum: WED, projekt: '1547-100', aktivitet: 'PROJEKTL_D', kommentar: 'Ärendehantering', h: 2 },
      { datum: THU, projekt: '1547-100', aktivitet: 'PROJEKTL_D', kommentar: 'Ärendehantering', h: 7 },
    ]);
    expect(r.dagar).toEqual([WED, THU]);
  });

  it('påfyllnad med annan kommentar blir en egen rad', () => {
    const r = okV(weekOf(DATE, { 2: [AH(6), AH(2, 'Kodgranskning')] }), minne([{ datum: WED, h: 6 }]), NYTT);
    expect(r.week.rows).toEqual([{
      projekt: '1547-100', aktivitet: 'PROJEKTL_D', cells: [null, null, { h: 2, text: 'Kodgranskning' }, null, null, null, null],
    }]);
  });

  it('mindre än exporterat ger ingen cell och inget fel', () => {
    const r = okV(weekOf(DATE, { 0: [AH(1)], 2: [AH(4)] }), minne([{ datum: WED, h: 6 }]), NYTT);
    expect(r.dagar).toEqual([MON]);
  });

  it('oförändrad vecka ger inget nytt att exportera', () => {
    expect(problemsV(weekOf(DATE, { 2: [AH(6)] }), minne([{ datum: WED, h: 6 }]), NYTT))
      .toEqual([{ date: null, text: 'Inget nytt att exportera' }]);
  });

  it('ingenting från startdagen säger från och med vilken dag', () => {
    const docs = weekOf(DATE, { 0: [AH(2)] });
    expect(problemsV(docs, S, { fran: WED, baraNytt: true }))
      .toEqual([{ date: null, text: 'Inget nytt att exportera från och med Ons 18/11' }]);
    expect(problemsV(docs, S, { fran: WED, baraNytt: false }))
      .toEqual([{ date: null, text: 'Inga poster att exportera från och med Ons 18/11' }]);
  });

  it('utan bara det nya exporteras allt trots minnet', () => {
    const r = okV(weekOf(DATE, { 2: [AH(8)] }), minne([{ datum: WED, h: 6 }]), { fran: MON, baraNytt: false });
    expect(r.week.rows[0].cells[2]).toEqual({ h: 8, text: 'Ärendehantering' });
  });

  it('24-timmarsgränsen gäller den exporterade cellen', () => {
    const docs = weekOf(DATE, { 2: [AH(20, 'Lång dag'), AH(6, 'Lång dag')] });
    const s = minne([{ datum: WED, h: 20, kommentar: 'Lång dag' }]);
    expect(okV(docs, s, NYTT).week.rows[0].cells[2]).toEqual({ h: 6, text: 'Lång dag' });
    expect(problemsV(docs, s, { fran: MON, baraNytt: false })[0].text).toContain('26 h');
  });

  it('minnet följer rapporten efter exporten, så att tid som minskats och rättats i Swinx inte döljer ny tid', () => {
    const val: ExportVal = { fran: MON, baraNytt: true };
    let s: Settings = S;
    const exportera = (docs: Map<string, DayDoc>) => {
      const r = okV(docs, s, val);
      s = rememberExport(s, DATE, r.minne, val.fran, '2026-11-18T12:00');
      return r;
    };
    exportera(weekOf(DATE, { 2: [AH(6, 'PR')] }));
    exportera(weekOf(DATE, { 2: [AH(4, 'PR')], 3: [AH(7)] })); // 2 h mindre på onsdag, rättat för hand i Swinx
    const r = exportera(weekOf(DATE, { 2: [AH(5, 'PR')], 3: [AH(7)] }));
    expect(r.cells).toEqual([{ datum: WED, projekt: '1547-100', aktivitet: 'PROJEKTL_D', kommentar: 'PR', h: 1 }]);
    expect(problemsV(weekOf(DATE, { 2: [AH(5, 'PR')], 3: [AH(7)] }), s, val)).toEqual([{ date: null, text: 'Inget nytt att exportera' }]);
  });

  it('json har off bara på överhoppade dagar', () => {
    const { week } = okV(weekOf(DATE, { 3: [AH(1)] }), S, { fran: WED, baraNytt: false });
    const days = JSON.parse(swinxJson(week))[0].days;
    expect(days[1]).toEqual({ d: 'Tis 17/11', off: 'före startdagen' });
    expect(days[2]).toEqual({ d: 'Ons 18/11' });
  });
});

describe('exportOverview', () => {
  const MON = '2026-11-16';
  const TUE = '2026-11-17';
  const WED = '2026-11-18';
  const AH = (h: number | null, kommentar = 'Ärendehantering') => P('1547-100', 'PROJEKTL_D', h, kommentar);
  const SM = (h: number) => P('1321', 'INTMÖT_I', h, 'Statusmöte');
  const minne = (celler: { datum: string; h: number; projekt?: string; aktivitet?: string; kommentar?: string }[]): Settings => ({
    ...S,
    exporterat: [{
      mandag: MON,
      senast: '2026-11-18T12:38',
      celler: celler.map((c) => ({
        datum: c.datum, projekt: c.projekt ?? '1547-100', aktivitet: c.aktivitet ?? 'PROJEKTL_D', kommentar: c.kommentar ?? 'Ärendehantering', h: c.h,
      })),
    }],
  });
  const ov = (docs: Map<string, DayDoc>, s: Settings, val: ExportVal) => exportOverview(DATE, docs, s, val);

  it('nytt och exporterat per dag, och senast', () => {
    const docs = weekOf(DATE, { 0: [AH(8)], 2: [AH(6), AH(2, 'Kodgranskning'), AH(null)], 3: [AH(7)] });
    const r = ov(docs, minne([{ datum: MON, h: 8 }, { datum: WED, h: 6 }]), { fran: MON, baraNytt: true });
    expect(r.dagar.map((d) => [d.date, d.nytt, d.exporterat])).toEqual([
      [MON, 0, 8], [TUE, 0, 0], [WED, 2, 6], ['2026-11-19', 7, 0], ['2026-11-20', 0, 0], ['2026-11-21', 0, 0], ['2026-11-22', 0, 0],
    ]);
    expect(r.belopp).toBe(9);
    expect(r.varningar).toEqual([]);
    expect(r.senast).toBe('2026-11-18T12:38');
    expect(ov(docs, S, { fran: MON, baraNytt: true }).senast).toBeNull();
  });

  it('beloppet följer startdagen och krysset', () => {
    const docs = weekOf(DATE, { 0: [AH(8)], 2: [AH(8)] });
    const s = minne([{ datum: MON, h: 8 }, { datum: WED, h: 6 }]);
    expect(ov(docs, s, { fran: MON, baraNytt: true }).belopp).toBe(2);
    expect(ov(docs, s, { fran: MON, baraNytt: false }).belopp).toBe(16);
    expect(ov(docs, s, { fran: WED, baraNytt: false }).belopp).toBe(8);
  });

  it('poster utan kommentar räknas som nytt', () => {
    expect(ov(weekOf(DATE, { 0: [P('1321', 'UTVBUG_I', 2)] }), S, { fran: MON, baraNytt: true }).dagar[0].nytt).toBe(2);
  });

  it('varnar när tiden är mindre än det som exporterades', () => {
    const r = ov(weekOf(DATE, { 1: [SM(0.5)] }), minne([{ datum: TUE, h: 1, projekt: '1321', aktivitet: 'INTMÖT_I', kommentar: 'Statusmöte' }]), { fran: MON, baraNytt: true });
    expect(r.varningar).toEqual(['Tis 17/11: 1321 / INTMÖT_I "Statusmöte": 0,5 h mindre än det som exporterades. Rätta för hand i Swinx; efter exporten räknas det som rättat.']);
  });

  it('varnar när en exporterad post finns inte längre', () => {
    const r = ov(weekOf(DATE, {}), minne([{ datum: WED, h: 1, kommentar: 'X' }]), { fran: MON, baraNytt: true });
    expect(r.varningar).toEqual(['Ons 18/11: 1547-100 / PROJEKTL_D "X": 1 h exporterades men finns inte längre i rapporten. Ta bort i Swinx; efter exporten räknas det som borttaget.']);
  });

  it('utan krysset varnar för dubbletter i stället för mindre tid från startdagen', () => {
    const s = minne([{ datum: TUE, h: 1, projekt: '1321', aktivitet: 'INTMÖT_I', kommentar: 'Statusmöte' }, { datum: WED, h: 6 }]);
    const docs = weekOf(DATE, { 1: [SM(0.5)], 2: [AH(6)] });
    expect(ov(docs, s, { fran: MON, baraNytt: false }).varningar)
      .toEqual(['7 h från och med Mån 16/11 är redan exporterade och kommer in två gånger om de finns kvar i Swinx.']);
    expect(ov(docs, s, { fran: WED, baraNytt: false }).varningar).toEqual([
      'Tis 17/11: 1321 / INTMÖT_I "Statusmöte": 0,5 h mindre än det som exporterades. Rätta för hand i Swinx.',
      '6 h från och med Ons 18/11 är redan exporterade och kommer in två gånger om de finns kvar i Swinx.',
    ]);
  });

  it('varnar för det som inte har exporterats före startdagen', () => {
    const r = ov(weekOf(DATE, { 0: [AH(2)], 2: [AH(3)] }), S, { fran: WED, baraNytt: true });
    expect(r.varningar).toEqual(['Mån 16/11: 2 h har inte exporterats och ligger före startdagen.']);
    expect(r.belopp).toBe(3);
  });
});
