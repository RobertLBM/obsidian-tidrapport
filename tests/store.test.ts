import { describe, it, expect } from 'vitest';
import { DayStore, type VaultPort } from '../src/store';
import { addPost, parseDay, StaleRowError } from '../src/dayTable';
import { recurringFor } from '../src/recurring';
import type { Aterkommande, Post } from '../src/model';
import { weekDates } from '../src/dates';
import { P, DAG_17 } from './fixtures';

class FakeVault implements VaultPort {
  files: Map<string, string>;
  constructor(init: Record<string, string> = {}) { this.files = new Map(Object.entries(init)); }
  async read(path: string) { return this.files.get(path) ?? null; }
  async modify(path: string, fn: (t: string) => string) {
    const t = this.files.get(path);
    if (t === undefined) throw new Error('saknas: ' + path);
    this.files.set(path, fn(t));
  }
  async create(path: string, text: string) {
    if (this.files.has(path)) throw new Error('finns redan: ' + path);
    this.files.set(path, text);
  }
  locked = new Set<string>();
  async rename(from: string, to: string) {
    if (this.locked.has(from)) throw new Error('låst');
    const t = this.files.get(from);
    if (t === undefined) throw new Error('saknas: ' + from);
    if (this.files.has(to)) throw new Error('finns redan: ' + to);
    this.files.delete(from);
    this.files.set(to, t);
  }
  async listMarkdown(folder: string) {
    return [...this.files.keys()].filter((p) => p.startsWith(folder + '/') && p.endsWith('.md'));
  }
}

const F = 'Tidsrapportering';
const path17 = `${F}/2026/v47/2026-11-17.md`;
const path18 = `${F}/2026/v47/2026-11-18.md`;

describe('DayStore', () => {
  it('apply skapar ny fil', async () => {
    const v = new FakeVault();
    const s = new DayStore(v, () => F);
    await s.apply('2026-11-18', (d) => addPost(d, P('1321', 'UTV_L', 1, 'a')));
    expect(v.files.get(path18)).toContain('| 1321    | UTV_L     | 1   | a         |');
  });
  it('apply ändrar befintlig fil och bevarar text', async () => {
    const v = new FakeVault({ [path17]: DAG_17 });
    const s = new DayStore(v, () => F);
    await s.apply('2026-11-17', (d) => addPost(d, P('0020', 'INTMÖT_I', 1, 'Checkin')));
    const text = v.files.get(path17)!;
    expect(text.startsWith('1547-100\n\n| Projekt ')).toBe(true);
    expect(text).toContain('| 0020     | INTMÖT_I   | 1   | Checkin   |');
  });
  it('load på saknad fil ger tom dag', async () => {
    const s = new DayStore(new FakeVault(), () => F);
    expect((await s.load('2026-11-20')).rows).toEqual([]);
  });
  it('loadWeek ger 7 dagar', async () => {
    const s = new DayStore(new FakeVault({ [path17]: DAG_17 }), () => F);
    const week = await s.loadWeek('2026-11-17');
    expect([...week.keys()]).toEqual(weekDates('2026-11-17'));
    expect(week.get('2026-11-17')!.rows).toHaveLength(4);
  });
  it('pathFor och isReportPath följer år och vecka', () => {
    let folder = F;
    const s = new DayStore(new FakeVault(), () => folder);
    expect(s.pathFor('2026-11-25')).toBe(`${F}/2026/v48/2026-11-25.md`);
    expect(s.pathFor('2026-02-02')).toBe(`${F}/2026/v06/2026-02-02.md`);
    expect(s.pathFor('2026-12-31')).toBe(`${F}/2026/v53/2026-12-31.md`);
    expect(s.pathFor('2027-01-01')).toBe(`${F}/2026/v53/2027-01-01.md`);
    expect(s.pathFor('2027-01-04')).toBe(`${F}/2027/v01/2027-01-04.md`);
    expect(s.isReportPath(`${F}/2026/v47/2026-11-17.md`)).toBe(true);
    expect(s.isReportPath(`${F}/2026-11-17.md`)).toBe(false);
    expect(s.isReportPath(`${F}/2026/v48/2026-11-17.md`)).toBe(false);
    expect(s.isReportPath(`${F}/2026/v47/Anteckning.md`)).toBe(false);
    expect(s.isReportPath('Annat/2026/v47/2026-11-17.md')).toBe(false);
    folder = 'Tid';
    expect(s.pathFor('2026-11-17')).toBe('Tid/2026/v47/2026-11-17.md');
  });
  it('usedCodes tar med otolkbara rader och ignorerar andra filer', async () => {
    const v = new FakeVault({
      [path17]: DAG_17,
      [path18]: '| Projekt | Aktivitet | Tid | Kommentar |\n|---|---|---|---|\n| 0062 | FRISKV_I | 1.5 | x |\n',
      [`${F}/Anteckning.md`]: '| Projekt | Aktivitet | Tid | Kommentar |\n|---|---|---|---|\n| 9999 | ZZZ | 1 | x |\n',
    });
    const used = await new DayStore(v, () => F).usedCodes();
    expect([...used.projekt].sort()).toEqual(['0062', '1321', '1547-100']);
    expect([...used.aktivitet].sort()).toEqual(['FRISKV_I', 'PROJEKTL_D', 'UTVBUG_I', 'UTV_L']);
  });
  it('movePost flyttar posten', async () => {
    const v = new FakeVault({ [path17]: DAG_17 });
    const s = new DayStore(v, () => F);
    await s.movePost('2026-11-17', 0, P('1547-100', 'PROJEKTL_D', 2), '2026-11-18', P('1547-100', 'PROJEKTL_D', 2, 'flyttad'));
    expect(v.files.get(path17)).not.toContain('PROJEKTL_D');
    expect(v.files.get(path18)).toContain('| 1547-100 | PROJEKTL_D | 2   | flyttad   |');
  });
  it('movePost med inaktuell rad skriver ingenting', async () => {
    const v = new FakeVault({ [path17]: DAG_17 });
    const s = new DayStore(v, () => F);
    await expect(s.movePost('2026-11-17', 0, P('1547-100', 'PROJEKTL_D', 3), '2026-11-18', P('1547-100', 'PROJEKTL_D', 3)))
      .rejects.toThrow(StaleRowError);
    expect(v.files.get(path17)).toBe(DAG_17);
    expect(v.files.has(path18)).toBe(false);
  });
});

describe('DayStore med återkommande poster', () => {
  const MON = '2026-11-23';
  const pathMon = `${F}/2026/v48/${MON}.md`;
  const CHECKIN: Aterkommande = { dagar: [0], intervall: 1, start: null, projekt: '0020', aktivitet: 'INTMÖT_I', tid: 1, kommentar: 'Checkin' };
  const rec = (date: string, first: Post) => recurringFor(date, [CHECKIN], first);
  const posts = (text: string | undefined) =>
    parseDay(text ?? '').rows.flatMap((r) => (r.kind === 'post' ? [r.post] : []));

  it('addPost på en ny dag lägger in återkommande poster först', async () => {
    const v = new FakeVault();
    await new DayStore(v, () => F, rec).addPost(MON, P('1321', 'UTV_L', 1, 'a'));
    expect(posts(v.files.get(pathMon))).toEqual([P('0020', 'INTMÖT_I', 1, 'Checkin'), P('1321', 'UTV_L', 1, 'a')]);
  });

  it('addPost i en befintlig fil utan poster lägger inte in återkommande poster', async () => {
    const header = '| Projekt | Aktivitet | Tid | Kommentar |\n| --- | --- | --- | --- |\n';
    const v = new FakeVault({ [pathMon]: header });
    await new DayStore(v, () => F, rec).addPost(MON, P('1321', 'UTV_L', 1, 'a'));
    expect(posts(v.files.get(pathMon))).toEqual([P('1321', 'UTV_L', 1, 'a')]);
  });

  it('addPost i en handskapad fil utan tabell lägger inte in återkommande poster', async () => {
    const v = new FakeVault({ [pathMon]: 'Anteckning\n' });
    await new DayStore(v, () => F, rec).addPost(MON, P('1321', 'UTV_L', 1, 'a'));
    expect(v.files.get(pathMon)!.startsWith('Anteckning\n')).toBe(true);
    expect(posts(v.files.get(pathMon))).toEqual([P('1321', 'UTV_L', 1, 'a')]);
  });

  it('movePost till en dag utan fil lägger in återkommande poster', async () => {
    const v = new FakeVault({ [path17]: DAG_17 });
    await new DayStore(v, () => F, rec)
      .movePost('2026-11-17', 0, P('1547-100', 'PROJEKTL_D', 2), MON, P('1547-100', 'PROJEKTL_D', 2, 'flyttad'));
    expect(posts(v.files.get(pathMon))).toEqual([P('0020', 'INTMÖT_I', 1, 'Checkin'), P('1547-100', 'PROJEKTL_D', 2, 'flyttad')]);
    expect(v.files.get(path17)).not.toContain('PROJEKTL_D');
  });

  it('utan återkommande poster lägger addPost bara in posten', async () => {
    const v = new FakeVault();
    await new DayStore(v, () => F).addPost(MON, P('1321', 'UTV_L', 1, 'a'));
    expect(posts(v.files.get(pathMon))).toEqual([P('1321', 'UTV_L', 1, 'a')]);
  });
});

describe('tidy', () => {
  const at = (rel: string) => `${F}/${rel}`;

  it('flyttar filer direkt i mappen till år och vecka', async () => {
    const v = new FakeVault({ [at('2026-11-25.md')]: 'x' });
    const r = await new DayStore(v, () => F).tidy();
    expect(v.files.get(at('2026/v48/2026-11-25.md'))).toBe('x');
    expect(v.files.has(at('2026-11-25.md'))).toBe(false);
    expect(r).toEqual({ moved: [at('2026-11-25.md')], conflicts: [], failed: [] });
  });
  it('flyttar en fil i fel veckomapp', async () => {
    const v = new FakeVault({ [at('2026/v47/2026-11-25.md')]: 'x' });
    await new DayStore(v, () => F).tidy();
    expect([...v.files.keys()]).toEqual([at('2026/v48/2026-11-25.md')]);
  });
  it('rör inte filer som ligger rätt, andra anteckningar eller filer utanför mappen', async () => {
    const init = { [at('2026/v48/2026-11-24.md')]: 'a', [at('Anteckning.md')]: 'b', 'Annat/2026-11-25.md': 'c' };
    const v = new FakeVault(init);
    const r = await new DayStore(v, () => F).tidy();
    expect(Object.fromEntries(v.files)).toEqual(init);
    expect(r).toEqual({ moved: [], conflicts: [], failed: [] });
  });
  it('krock: flyttar inte och rapporterar', async () => {
    const init = { [at('2026-11-25.md')]: 'gammal', [at('2026/v48/2026-11-25.md')]: 'ny' };
    const v = new FakeVault(init);
    const r = await new DayStore(v, () => F).tidy();
    expect(Object.fromEntries(v.files)).toEqual(init);
    expect(r).toEqual({ moved: [], conflicts: [at('2026-11-25.md')], failed: [] });
  });
  it('samma datum på två fel ställen: den andra blir krock', async () => {
    const v = new FakeVault({ [at('2026-11-25.md')]: 'a', [at('2026/v47/2026-11-25.md')]: 'b' });
    const r = await new DayStore(v, () => F).tidy();
    expect(r.moved).toHaveLength(1);
    expect(r.conflicts).toHaveLength(1);
    expect(v.files.size).toBe(2);
    expect([...v.files.values()].sort()).toEqual(['a', 'b']);
    expect(v.files.has(at('2026/v48/2026-11-25.md'))).toBe(true);
  });
  it('en fil som inte går att flytta stoppar inte de andra', async () => {
    const v = new FakeVault({ [at('2026-11-23.md')]: 'a', [at('2026-11-24.md')]: 'b', [at('2026-11-25.md')]: 'c' });
    v.locked.add(at('2026-11-24.md'));
    const r = await new DayStore(v, () => F).tidy();
    expect(r.moved).toEqual([at('2026-11-23.md'), at('2026-11-25.md')]);
    expect(r.failed).toEqual([{ path: at('2026-11-24.md'), message: 'låst' }]);
    expect(v.files.get(at('2026/v48/2026-11-25.md'))).toBe('c');
    expect(v.files.get(at('2026-11-24.md'))).toBe('b');
  });
  it('årsskiftet', async () => {
    const v = new FakeVault({ [at('2027-01-01.md')]: 'x' });
    await new DayStore(v, () => F).tidy();
    expect([...v.files.keys()]).toEqual([at('2026/v53/2027-01-01.md')]);
  });
});
