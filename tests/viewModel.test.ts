import { describe, it, expect } from 'vitest';
import { buildDayVM, buildWeekVM, validatePostForm, projektOptions, aktivitetOptions, pendingFor } from '../src/viewModel';
import { addPost, emptyDay, parseDay, type DayDoc } from '../src/dayTable';
import { DEFAULT_SETTINGS, addAktivitet, addProjekt, setDold, sortByKod } from '../src/registry';
import { weekDates } from '../src/dates';
import { P, DAG_17 } from './fixtures';

const DAG_16 = [
  P('1547-100', 'PROJEKTL_D', 2, 'Ärendehantering'), P('1547-100', 'SPEC_D', 1, 'Tidsuppskattning'),
  P('1547-100', 'INTMÖT_I', 1, 'Avstämning'), P('1547-100', 'INTMÖT_I', 0.5, 'Avstämning'),
  P('1321', 'UTVBUG_I', 2, 'Diverse PR'), P('1321', 'INTMÖT_I', null), P('1547-100', 'KUNDMÖT_D', 1, 'Avstämning'),
  P('0020', 'INTMÖT_I', 1, 'Checkin'),
].reduce<DayDoc>((d, p) => addPost(d, p), emptyDay());

describe('buildDayVM', () => {
  it('handskriven fil 17 nov', () => {
    const vm = buildDayVM(parseDay(DAG_17), DEFAULT_SETTINGS);
    expect(vm.total).toBe(4);
    expect(vm.ofullstandiga).toBe(3);
    expect(vm.poster[0].saknas).toEqual(['kommentar']);
    expect(vm.poster[1].saknas).toEqual(['tid', 'kommentar']);
    expect(vm.poster.map((p) => p.rowIndex)).toEqual([0, 1, 2]);
    expect(vm.varningar).toEqual([]);
  });
  it('okänd kod markeras, dold kod räknas som känd', () => {
    const s = setDold(DEFAULT_SETTINGS, 'aktivitet', 'UTV_L', true);
    const doc = addPost(addPost(emptyDay(), P('XYZ', 'UTV_L', 1, 'a')), P('1321', 'UTV_L', 1, 'b'));
    const vm = buildDayVM(doc, s);
    expect(vm.poster.map((p) => p.okandKod)).toEqual([true, false]);
  });
  it('otolkbar rad blir varning och räknas inte', () => {
    const doc = parseDay('| Projekt | Aktivitet | Tid | Kommentar |\n|---|---|---|---|\n| 1321 | UTV_L | 1.5 | x |\n| 1321 | UTV_L | 1 | y |\n');
    const vm = buildDayVM(doc, DEFAULT_SETTINGS);
    expect(vm.varningar).toEqual([{ rowIndex: 0, raw: '| 1321 | UTV_L | 1.5 | x |', reason: 'Använd kommatecken som decimaltecken, t.ex. 1,5' }]);
    expect(vm.total).toBe(1);
    expect(vm.poster[0].rowIndex).toBe(1);
  });
});

describe('buildWeekVM', () => {
  it('vecka 47', () => {
    const docs = new Map(weekDates('2026-11-17').map((d) => [d, emptyDay()]));
    docs.set('2026-11-16', DAG_16);
    docs.set('2026-11-17', parseDay(DAG_17));
    const vm = buildWeekVM('2026-11-17', docs);
    expect(vm.vecka).toBe(47);
    expect(vm.dagar[0]).toEqual({ date: '2026-11-16', total: 8.5, ofullstandig: true });
    expect(vm.dagar[2]).toEqual({ date: '2026-11-18', total: 0, ofullstandig: false });
    expect(vm.total).toBe(12.5);
  });
});

describe('fynd från granskningen', () => {
  it('dag med bara otolkbara rader flaggas i veckoraden', () => {
    const docs = new Map(weekDates('2026-11-17').map((d) => [d, emptyDay()]));
    docs.set('2026-11-18', parseDay('| Projekt | Aktivitet | Tid | Kommentar |\n|---|---|---|---|\n| 1321 | UTV_L | 1.5 | x |\n'));
    expect(buildWeekVM('2026-11-17', docs).dagar[2]).toEqual({ date: '2026-11-18', total: 0, ofullstandig: true });
  });
  it('varningsrader visas utan CR', () => {
    const doc = parseDay('| Projekt | Aktivitet | Tid | Kommentar |\r\n|---|---|---|---|\r\n| 1321 | UTV_L | 1.5 | x |\r\n');
    expect(buildDayVM(doc, DEFAULT_SETTINGS).varningar[0].raw).toBe('| 1321 | UTV_L | 1.5 | x |');
  });
  it('pendingFor följer posten, inte radnumret', () => {
    const vm = buildDayVM(parseDay(DAG_17), DEFAULT_SETTINGS);
    const pending = { date: '2026-11-17', rowIndex: 1, post: P('1547-100', 'UTV_L', null) };
    expect(pendingFor(pending, '2026-11-17', vm.poster[1])).toBe(true);
    expect(pendingFor({ ...pending, rowIndex: 0 }, '2026-11-17', vm.poster[0])).toBe(false);
    expect(pendingFor(pending, '2026-11-18', vm.poster[1])).toBe(false);
    expect(pendingFor(null, '2026-11-17', vm.poster[1])).toBe(false);
  });
});

describe('validatePostForm', () => {
  it('godkänt formulär trimmar och plattar till kommentaren', () => {
    expect(validatePostForm({ datum: '2026-11-17', projekt: '1321', aktivitet: 'UTV_L', tid: '', kommentar: ' rad1\nrad2 ' }))
      .toEqual({ ok: true, datum: '2026-11-17', post: { projekt: '1321', aktivitet: 'UTV_L', tid: null, kommentar: 'rad1 rad2' } });
  });
  it('alla fel', () => {
    expect(validatePostForm({ datum: 'x', projekt: '__new', aktivitet: '', tid: '1.5', kommentar: '' })).toEqual({
      ok: false,
      errors: {
        datum: 'Ange ett giltigt datum', projekt: 'Välj ett projekt', aktivitet: 'Välj en aktivitet',
        tid: 'Använd kommatecken som decimaltecken, t.ex. 1,5',
      },
    });
  });
});

describe('options', () => {
  const s = setDold(DEFAULT_SETTINGS, 'projekt', '0062', true);
  it('dolda visas inte', () => {
    const o = projektOptions(s, null);
    expect(o).toHaveLength(3);
    expect(o[0]).toEqual({ value: '0020', label: '0020 – Verksamhetsutveckling' });
  });
  it('aktuell dold eller okänd kod läggs till', () => {
    const o = projektOptions(s, '0062');
    expect(o).toHaveLength(4);
    expect(o[3]).toEqual({ value: '0062', label: '0062 – Friskvård (dold)' });
    expect(aktivitetOptions(s, 'ABC').at(-1)).toEqual({ value: 'ABC', label: 'ABC (okänd)' });
    expect(aktivitetOptions(s, 'UTV_L')).toHaveLength(14);
  });
  it('sorteras alfabetiskt på kod, med svenska Å Ä Ö sist', () => {
    const p = addProjekt(DEFAULT_SETTINGS, '1000', 'Nytt');
    if (!p.ok) throw new Error(p.error);
    expect(projektOptions(p.settings, null).map((o) => o.value)).toEqual(['0020', '0062', '1000', '1321', '1547-100']);
    const a1 = addAktivitet(DEFAULT_SETTINGS, 'ÖVR_I', '');
    if (!a1.ok) throw new Error(a1.error);
    const a2 = addAktivitet(a1.settings, 'ZON_I', '');
    if (!a2.ok) throw new Error(a2.error);
    expect(aktivitetOptions(a2.settings, null).map((o) => o.value)).toEqual([
      'FRISKV_I', 'INST_D', 'INST_I', 'INTMÖT_I', 'KUNDMÖT_D', 'PROJEKTL_D', 'SPEC_D',
      'UTRED_D', 'UTRED_I', 'UTV_F', 'UTV_L', 'UTVBUG_I', 'UTVNY_I', 'UTVUH_I', 'ZON_I', 'ÖVR_I',
    ]);
  });
});

describe('sortByKod', () => {
  it('sorterar en kopia och lämnar registret orört', () => {
    const list = [{ kod: 'b' }, { kod: 'A' }, { kod: 'Ö' }, { kod: 'z' }];
    expect(sortByKod(list).map((x) => x.kod)).toEqual(['A', 'b', 'z', 'Ö']);
    expect(list.map((x) => x.kod)).toEqual(['b', 'A', 'Ö', 'z']);
  });
});

describe('buildDayVM och återkommande poster', () => {
  const s = {
    ...DEFAULT_SETTINGS,
    aterkommande: [{ dagar: [0], intervall: 1, start: null, projekt: '0020', aktivitet: 'INTMÖT_I', tid: 1, kommentar: 'Checkin' }],
  };
  const doc = [P('0020', 'INTMÖT_I', 1, 'Checkin'), P('1321', 'UTV_L', 1, 'a')]
    .reduce<DayDoc>((d, p) => addPost(d, p), emptyDay());

  it('märker poster som matchar en definition för dagens veckodag', () => {
    expect(buildDayVM(doc, s, '2026-11-16').poster.map((r) => r.aterkommande)).toEqual([true, false]);
    expect(buildDayVM(doc, s, '2026-11-17').poster.map((r) => r.aterkommande)).toEqual([false, false]);
  });

  it('utan datum märks ingenting', () => {
    expect(buildDayVM(doc, s).poster.map((r) => r.aterkommande)).toEqual([false, false]);
  });
});
