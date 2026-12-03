import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings, addProjekt, addAktivitet, setDold, setNamn, removeKod, projektLabel, aktivitetLabel } from '../src/registry';

describe('registry', () => {
  it('startregistret', () => {
    expect(DEFAULT_SETTINGS.rapportmapp).toBe('Tidsrapportering');
    expect(DEFAULT_SETTINGS.projekt).toEqual([
      { kod: '0020', namn: 'Verksamhetsutveckling', dold: false }, { kod: '0062', namn: 'Friskvård', dold: false },
      { kod: '1547-100', namn: '', dold: false }, { kod: '1321', namn: '', dold: false }]);
    expect(DEFAULT_SETTINGS.aktiviteter.map(a => a.kod)).toEqual(['PROJEKTL_D', 'UTV_L', 'UTV_F', 'UTVUH_I', 'UTVBUG_I',
      'UTVNY_I', 'UTRED_I', 'UTRED_D', 'INST_I', 'INST_D', 'FRISKV_I', 'SPEC_D', 'INTMÖT_I', 'KUNDMÖT_D']);
    expect(DEFAULT_SETTINGS.senast).toEqual({ projekt: null, aktivitet: null });
  });
  it('mergeSettings', () => {
    const a = mergeSettings(null);
    expect(a).toEqual(DEFAULT_SETTINGS);
    a.projekt.push({ kod: 'X', namn: '', dold: false });
    expect(DEFAULT_SETTINGS.projekt).toHaveLength(4);
    expect(mergeSettings({ rapportmapp: 'Tid' }).rapportmapp).toBe('Tid');
    expect(mergeSettings({ rapportmapp: 'Tid' }).aktiviteter).toHaveLength(14);
  });
  it('validering av ny kod', () => {
    expect(addProjekt(DEFAULT_SETTINGS, '  ', '')).toEqual({ ok: false, error: 'Ange en kod' });
    expect(addProjekt(DEFAULT_SETTINGS, 'A|B', '')).toEqual({ ok: false, error: 'Koden får inte innehålla | eller radbrytningar' });
    expect(addAktivitet(DEFAULT_SETTINGS, 'utv_l', '')).toEqual({ ok: false, error: 'Koden finns redan' });
    const r = addProjekt(DEFAULT_SETTINGS, ' 1600 ', 'Nytt');
    expect(r.ok && r.settings.projekt.at(-1)).toEqual({ kod: '1600', namn: 'Nytt', dold: false });
    expect(DEFAULT_SETTINGS.projekt).toHaveLength(4);
  });
  it('dölj, byt namn och ta bort', () => {
    expect(setDold(DEFAULT_SETTINGS, 'aktivitet', 'UTV_F', true).aktiviteter[2].dold).toBe(true);
    expect(DEFAULT_SETTINGS.aktiviteter[2].dold).toBe(false);
    expect(setNamn(DEFAULT_SETTINGS, 'projekt', '1321', 'Intern').projekt[3].namn).toBe('Intern');
    expect(setNamn(DEFAULT_SETTINGS, 'aktivitet', 'UTV_L', 'Utveckling').aktiviteter[1].beskrivning).toBe('Utveckling');
    expect(removeKod(DEFAULT_SETTINGS, 'projekt', '1321', new Set(['1321'])))
      .toEqual({ ok: false, error: 'Koden används i rapporter. Dölj den i stället.' });
    const r = removeKod(DEFAULT_SETTINGS, 'projekt', '0062', new Set(['1321']));
    expect(r.ok && r.settings.projekt.map(p => p.kod)).toEqual(['0020', '1547-100', '1321']);
  });
  it('etiketter', () => {
    expect(projektLabel(DEFAULT_SETTINGS.projekt[0])).toBe('0020 – Verksamhetsutveckling');
    expect(projektLabel(DEFAULT_SETTINGS.projekt[2])).toBe('1547-100');
    expect(aktivitetLabel({ kod: 'UTV_L', beskrivning: 'Utveckling', dold: false })).toBe('UTV_L – Utveckling');
    expect(aktivitetLabel(DEFAULT_SETTINGS.aktiviteter[0])).toBe('PROJEKTL_D');
  });
  it('mergeSettings: mapp för swinx-fill', () => {
    const standard = 'C:\\Git\\tools\\swinx-fill';
    expect(mergeSettings(undefined).swinxMapp).toBe(standard);
    expect(mergeSettings({ swinxMapp: 'D:\\x' }).swinxMapp).toBe('D:\\x');
    expect(mergeSettings({ swinxMapp: '  ' }).swinxMapp).toBe(standard);
    expect(mergeSettings({ swinxMapp: 3 }).swinxMapp).toBe(standard);
  });
});
