import { describe, it, expect } from 'vitest';
import { weekdayIndex, weeksBetween } from '../src/dates';
import {
  DEFAULT_SETTINGS, addAterkommande, aterkommandeFromPost, mergeSettings, parseIntervall, removeAterkommande, removeKod,
  setAterkommandeIntervall, setAterkommandeStart, toggleAterkommandeDag, updateAterkommande,
} from '../src/registry';
import { appliesOn, isRecurring, matchesRecurring, recurringFor } from '../src/recurring';
import type { Aterkommande, Settings } from '../src/model';
import { P } from './fixtures';

const MON = '2026-11-16';
const TUE = '2026-11-17';

const A = (
  dagar: number[], projekt: string, aktivitet: string, tid: number | null = null, kommentar = '',
  intervall = 1, start: string | null = null,
): Aterkommande =>
  ({ dagar, intervall, start, projekt, aktivitet, tid, kommentar });

const CHECKIN = A([0], '0020', 'INTMÖT_I', 1, 'Checkin');

describe('weekdayIndex', () => {
  it('måndag är 0 och söndag 6', () => {
    expect(weekdayIndex(MON)).toBe(0);
    expect(weekdayIndex('2026-11-22')).toBe(6);
  });
});

describe('återkommande i registret', () => {
  it('mergeSettings utan återkommande ger tom lista', () => {
    expect(mergeSettings(undefined).aterkommande).toEqual([]);
    expect(mergeSettings({ aterkommande: 'x' }).aterkommande).toEqual([]);
  });

  it('mergeSettings behåller giltiga och rättar trasiga värden', () => {
    const s = mergeSettings({
      aterkommande: [
        CHECKIN,
        { dagar: [6, 0, 0, 9, 'x', 2.5], projekt: '1321', aktivitet: 'UTV_L', tid: 1.25, kommentar: 3 },
        { dagar: 'mån', projekt: 7, tid: '1' },
        'trasig',
        null,
      ],
    });
    expect(s.aterkommande).toEqual([
      CHECKIN,
      A([0, 6], '1321', 'UTV_L', null, ''),
      A([], '', '', null, ''),
    ]);
  });

  it('addAterkommande lägger till en pausad post med första synliga koderna', () => {
    expect(addAterkommande(DEFAULT_SETTINGS, '2026-11-18').aterkommande).toEqual([A([], '0020', 'FRISKV_I', null, '', 1, '2026-11-18')]);
  });

  it('updateAterkommande ändrar bara rätt post och rör inte originalet', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, aterkommande: [CHECKIN, A([1], '1321', 'UTV_L')] };
    const next = updateAterkommande(s, 1, { dagar: [1, 3], kommentar: 'Planering' });
    expect(next.aterkommande).toEqual([CHECKIN, A([1, 3], '1321', 'UTV_L', null, 'Planering')]);
    expect(s.aterkommande[1]).toEqual(A([1], '1321', 'UTV_L'));
  });

  it('removeAterkommande tar bort rätt post', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, aterkommande: [CHECKIN, A([1], '1321', 'UTV_L')] };
    expect(removeAterkommande(s, 0).aterkommande).toEqual([A([1], '1321', 'UTV_L')]);
  });

  it('en kod som används i en återkommande post kan inte tas bort', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, aterkommande: [CHECKIN] };
    expect(removeKod(s, 'projekt', '0020', new Set())).toEqual({ ok: false, error: 'Koden används i en återkommande post. Dölj den i stället.' });
    expect(removeKod(s, 'aktivitet', 'INTMÖT_I', new Set())).toEqual({ ok: false, error: 'Koden används i en återkommande post. Dölj den i stället.' });
    expect(removeKod(s, 'aktivitet', 'UTV_F', new Set()).ok).toBe(true);
  });
});

describe('recurringFor', () => {
  it('ger poster för rätt veckodag', () => {
    expect(recurringFor(MON, [CHECKIN], P('1321', 'UTV_L', 2, 'x'))).toEqual([P('0020', 'INTMÖT_I', 1, 'Checkin')]);
    expect(recurringFor(TUE, [CHECKIN], P('1321', 'UTV_L', 2, 'x'))).toEqual([]);
  });

  it('hoppar över definitionen när den nya posten är samma möte', () => {
    expect(recurringFor(MON, [CHECKIN], P('0020', 'INTMÖT_I', 0.5, ' Checkin '))).toEqual([]);
  });

  it('utan kommentar räcker samma projekt och aktivitet', () => {
    const def = A([0], '1547-100', 'PROJEKTL_D');
    expect(recurringFor(MON, [def], P('1547-100', 'PROJEKTL_D', 2, 'Ärendehantering'))).toEqual([]);
    expect(recurringFor(MON, [def], P('1547-100', 'SPEC_D', 1, 'x'))).toEqual([P('1547-100', 'PROJEKTL_D', null, '')]);
  });

  it('med kommentar läggs definitionen in när den nya posten har en annan kommentar', () => {
    expect(recurringFor(MON, [CHECKIN], P('0020', 'INTMÖT_I', 1, 'Annat möte'))).toEqual([P('0020', 'INTMÖT_I', 1, 'Checkin')]);
  });

  it('definition utan projekt eller aktivitet skapar ingen post', () => {
    expect(recurringFor(MON, [A([0], '', 'INTMÖT_I'), A([0], '0020', '')], P('1321', 'UTV_L', 1, 'x'))).toEqual([]);
  });

  it('kommentaren trimmas och ordningen följer listan', () => {
    const list = [A([0, 1], '1321', 'UTVBUG_I', 0.5, '  PR-genomgång '), CHECKIN];
    expect(recurringFor(MON, list, P('1321', 'UTV_L', 1, 'x'))).toEqual([
      P('1321', 'UTVBUG_I', 0.5, 'PR-genomgång'), P('0020', 'INTMÖT_I', 1, 'Checkin'),
    ]);
  });
});

describe('isRecurring och matchesRecurring', () => {
  it('märker poster som matchar en definition för dagens veckodag', () => {
    expect(isRecurring(MON, [CHECKIN], P('0020', 'INTMÖT_I', 1, 'Checkin'))).toBe(true);
    expect(isRecurring(TUE, [CHECKIN], P('0020', 'INTMÖT_I', 1, 'Checkin'))).toBe(false);
    expect(isRecurring(MON, [CHECKIN], P('0020', 'INTMÖT_I', 1, 'Annat'))).toBe(false);
  });

  it('matchesRecurring kräver projekt och aktivitet i definitionen', () => {
    expect(matchesRecurring(A([0], '', ''), P('', '', null, ''))).toBe(false);
  });
});

describe('toggleAterkommandeDag', () => {
  it('utgår från aktuella inställningar, så snabba klick inte skriver över varandra', () => {
    let s: Settings = { ...DEFAULT_SETTINGS, aterkommande: [A([], '0020', 'INTMÖT_I'), A([4], '1321', 'UTV_L')] };
    s = toggleAterkommandeDag(s, 0, 0);
    s = toggleAterkommandeDag(s, 0, 2);
    s = toggleAterkommandeDag(s, 0, 1);
    expect(s.aterkommande[0].dagar).toEqual([0, 1, 2]);
    s = toggleAterkommandeDag(s, 0, 1);
    expect(s.aterkommande[0].dagar).toEqual([0, 2]);
    expect(s.aterkommande[1].dagar).toEqual([4]);
  });

  it('index utanför listan ändrar ingenting', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, aterkommande: [CHECKIN] };
    expect(toggleAterkommandeDag(s, 3, 1).aterkommande).toEqual([CHECKIN]);
  });
});

describe('intervall och startdatum', () => {
  const VARANNAN = A([0], '0020', 'INTMÖT_I', 1, 'Avstämning', 2, '2026-11-16');

  it('weeksBetween räknar hela veckor mellan måndagarna', () => {
    expect(weeksBetween('2026-11-16', '2026-11-22')).toBe(0);
    expect(weeksBetween('2026-11-18', '2026-11-30')).toBe(2);
    expect(weeksBetween('2026-12-28', '2027-01-04')).toBe(1);
    expect(weeksBetween('2026-11-30', '2026-11-16')).toBe(-2);
  });

  it('varannan vecka från startveckan', () => {
    expect(appliesOn(VARANNAN, '2026-11-16')).toBe(true);
    expect(appliesOn(VARANNAN, '2026-11-23')).toBe(false);
    expect(appliesOn(VARANNAN, '2026-11-30')).toBe(true);
  });

  it('varannan vecka över årsskiftet räknas i veckor, inte veckonummer', () => {
    const v = A([0], '0020', 'INTMÖT_I', 1, '', 2, '2026-12-21'); // vecka 52
    expect(appliesOn(v, '2026-12-28')).toBe(false); // vecka 53
    expect(appliesOn(v, '2027-01-04')).toBe(true); // vecka 1, två veckor senare
  });

  it('inget före startdatumet, inte heller startveckans tidigare dagar', () => {
    const v = A([0, 2], '0020', 'INTMÖT_I', 1, '', 1, '2026-11-18'); // start en onsdag
    expect(appliesOn(v, '2026-11-09')).toBe(false);
    expect(appliesOn(v, '2026-11-16')).toBe(false);
    expect(appliesOn(v, '2026-11-18')).toBe(true);
    expect(appliesOn(v, '2026-11-23')).toBe(true);
  });

  it('utan startdatum gäller varje vecka och alla datum', () => {
    const v = A([0], '0020', 'INTMÖT_I', 1, '', 3, null);
    expect(appliesOn(v, '2020-01-06')).toBe(true);
    expect(appliesOn(v, '2026-11-23')).toBe(true);
  });

  it('recurringFor och isRecurring följer intervallet', () => {
    expect(recurringFor('2026-11-23', [VARANNAN], P('1321', 'UTV_L', 1, 'x'))).toEqual([]);
    expect(recurringFor('2026-11-30', [VARANNAN], P('1321', 'UTV_L', 1, 'x'))).toEqual([P('0020', 'INTMÖT_I', 1, 'Avstämning')]);
    expect(isRecurring('2026-11-23', [VARANNAN], P('0020', 'INTMÖT_I', 1, 'Avstämning'))).toBe(false);
    expect(isRecurring('2026-11-30', [VARANNAN], P('0020', 'INTMÖT_I', 1, 'Avstämning'))).toBe(true);
  });

  it('mergeSettings: ogiltigt intervall blir 1 och ogiltigt startdatum null', () => {
    const s = mergeSettings({
      aterkommande: [
        { dagar: [0], projekt: 'a', aktivitet: 'b', intervall: 2, start: '2026-11-16' },
        { dagar: [0], projekt: 'a', aktivitet: 'b', intervall: 0, start: '2026-02-30' },
        { dagar: [0], projekt: 'a', aktivitet: 'b', intervall: 2.5, start: 5 },
        { dagar: [0], projekt: 'a', aktivitet: 'b', intervall: 53 },
      ],
    });
    expect(s.aterkommande.map((a) => [a.intervall, a.start])).toEqual([[2, '2026-11-16'], [1, null], [1, null], [1, null]]);
  });

  it('parseIntervall', () => {
    expect(parseIntervall('2')).toEqual({ ok: true, value: 2 });
    expect(parseIntervall(' 1 ')).toEqual({ ok: true, value: 1 });
    expect(parseIntervall('52')).toEqual({ ok: true, value: 52 });
    for (const bad of ['0', '53', '1,5', '', 'x']) expect(parseIntervall(bad)).toEqual({ ok: false, error: 'Ange ett heltal 1–52' });
  });
});

describe('aterkommandeFromPost', () => {
  const post = P('0020', 'INTMÖT_I', 1, ' Checkin ');

  it('skapar en ny återkommande post från posten', () => {
    const s = aterkommandeFromPost(DEFAULT_SETTINGS, '2026-11-18', post, [2], 1);
    expect(s.aterkommande).toEqual([A([2], '0020', 'INTMÖT_I', 1, 'Checkin', 1, '2026-11-18')]);
    expect(DEFAULT_SETTINGS.aterkommande).toEqual([]);
  });

  it('slår ihop veckodagar med en likadan post varje vecka och behåller tidigaste start', () => {
    const base: Settings = { ...DEFAULT_SETTINGS, aterkommande: [A([0], '0020', 'INTMÖT_I', 1, 'Checkin', 1, '2026-11-20')] };
    expect(aterkommandeFromPost(base, '2026-11-18', post, [2, 0], 1).aterkommande)
      .toEqual([A([0, 2], '0020', 'INTMÖT_I', 1, 'Checkin', 1, '2026-11-18')]);
    const utanStart: Settings = { ...DEFAULT_SETTINGS, aterkommande: [A([0], '0020', 'INTMÖT_I', 1, 'Checkin', 1, null)] };
    expect(aterkommandeFromPost(utanStart, '2026-11-18', post, [2], 1).aterkommande[0].start).toBeNull();
  });

  it('olika intervall ger en ny post', () => {
    const base: Settings = { ...DEFAULT_SETTINGS, aterkommande: [A([0], '0020', 'INTMÖT_I', 1, 'Checkin', 1, '2026-11-16')] };
    const s = aterkommandeFromPost(base, '2026-11-18', post, [2], 2);
    expect(s.aterkommande).toHaveLength(2);
    expect(s.aterkommande[1]).toEqual(A([2], '0020', 'INTMÖT_I', 1, 'Checkin', 2, '2026-11-18'));
  });

  it('veckodagar sorteras och dubbletter tas bort', () => {
    expect(aterkommandeFromPost(DEFAULT_SETTINGS, '2026-11-18', post, [4, 0, 4], 1).aterkommande[0].dagar).toEqual([0, 4]);
  });
});

describe('intervall kräver startdatum', () => {
  const base = (intervall: number, start: string | null): Settings =>
    ({ ...DEFAULT_SETTINGS, aterkommande: [A([0], '0020', 'INTMÖT_I', 1, '', intervall, start)] });

  it('intervall över 1 utan startdatum får dagens datum som start', () => {
    expect(setAterkommandeIntervall(base(1, null), 0, 2, '2026-11-18').aterkommande[0])
      .toEqual(A([0], '0020', 'INTMÖT_I', 1, '', 2, '2026-11-18'));
  });

  it('ett befintligt startdatum behålls, och intervall 1 kräver inget startdatum', () => {
    expect(setAterkommandeIntervall(base(1, '2026-11-02'), 0, 3, '2026-11-18').aterkommande[0].start).toBe('2026-11-02');
    expect(setAterkommandeIntervall(base(2, null), 0, 1, '2026-11-18').aterkommande[0].start).toBeNull();
  });

  it('startdatum kan inte tömmas när intervallet är över 1', () => {
    expect(setAterkommandeStart(base(2, '2026-11-16'), 0, null))
      .toEqual({ ok: false, error: 'Ett intervall över 1 behöver ett startdatum' });
    const ok = setAterkommandeStart(base(1, '2026-11-16'), 0, null);
    expect(ok.ok && ok.settings.aterkommande[0].start).toBeNull();
    const datum = setAterkommandeStart(base(2, '2026-11-16'), 0, '2026-11-23');
    expect(datum.ok && datum.settings.aterkommande[0].start).toBe('2026-11-23');
  });

  it('mergeSettings: intervall över 1 utan startdatum läses som varje vecka', () => {
    const s = mergeSettings({ aterkommande: [{ dagar: [0], projekt: 'a', aktivitet: 'b', intervall: 3 }] });
    expect(s.aterkommande[0].intervall).toBe(1);
  });
});
