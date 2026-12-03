import { describe, it, expect } from 'vitest';
import { parseDay, serializeDay, emptyDay, addPost, updatePost, removePost, StaleRowError } from '../src/dayTable';
import { P, DAG_17 } from './fixtures';

describe('parseDay', () => {
  it('läser en handskriven fil med text före och tom rad sist', () => {
    const d = parseDay(DAG_17);
    expect(d.before).toEqual(['1547-100', '']);
    expect(d.rows.map(r => r.kind)).toEqual(['post', 'post', 'post', 'empty']);
    expect(d.rows[1]).toEqual({ kind: 'post', post: P('1547-100', 'UTV_L', null) });
    expect(d.after).toEqual(['']);
  });
  it('markerar otolkbara rader', () => {
    const d = parseDay(['| Projekt | Aktivitet | Tid | Kommentar |', '|---|---|---|---|',
      '| 1321 | UTVBUG_I | 1.5 | x |', '| 1321 | UTVBUG_I |', '|  | UTV_L | 1 | |', '| 1321 |  | 1 | |'].join('\n'));
    expect(d.rows.map(r => r.kind === 'invalid' ? r.reason : r.kind)).toEqual([
      'Använd kommatecken som decimaltecken, t.ex. 1,5', 'Fel antal kolumner', 'Projekt saknas', 'Aktivitet saknas']);
  });
  it('känner inte igen rubriken Kod', () => {
    expect(parseDay('| Projekt | Kod | Tid | Kommentar |\n|---|---|---|---|\n| a | b | 1 | c |').hasTable).toBe(false);
  });
});

describe('skrivning', () => {
  it('ny fil får exakt tabellformat', () => {
    const d = addPost(emptyDay(), P('1547-100', 'PROJEKTL_D', 2, 'Ärendehantering'));
    expect(serializeDay(d)).toBe([
      '| Projekt  | Aktivitet  | Tid | Kommentar       |',
      '| -------- | ---------- | --- | --------------- |',
      '| 1547-100 | PROJEKTL_D | 2   | Ärendehantering |', ''].join('\n'));
  });
  it('ny post hamnar före avslutande tomma rader, text före bevaras', () => {
    const out = serializeDay(addPost(parseDay(DAG_17), P('0020', 'INTMÖT_I', 0.5, 'Checkin'))).split('\n');
    expect(out.slice(0, 2)).toEqual(['1547-100', '']);
    expect(out[7]).toContain('| 0020 ');
    expect(out[7]).toContain('| 0,5 ');
    expect(out[8]).toBe('|          |            |     |           |');
  });
  it('fil utan tabell får tabellen efter en tom rad', () => {
    const out = serializeDay(addPost(parseDay('Anteckning\n'), P('1321', 'UTV_L', 1, 'x')));
    expect(out.startsWith('Anteckning\n\n| Projekt ')).toBe(true);
    expect(out.endsWith('|\n')).toBe(true);
  });
  it('text efter tabellen och otolkbara rader skrivs tillbaka ordagrant', () => {
    const src = '| Projekt | Aktivitet | Tid | Kommentar |\n|---|---|---|---|\n| 1321 | X | 1.5 | a |\n\n## Logg\nfritext\n';
    const out = serializeDay(addPost(parseDay(src), P('1321', 'UTV_L', 1, 'b')));
    expect(out).toContain('\n| 1321 | X | 1.5 | a |\n');
    expect(out.endsWith('\n\n## Logg\nfritext\n')).toBe(true);
  });
  it('bevarar CRLF och BOM', () => {
    const src = '﻿| Projekt | Aktivitet | Tid | Kommentar |\r\n|---|---|---|---|\r\n| 1321 | UTV_L | 1 | a |\r\n';
    const out = serializeDay(addPost(parseDay(src), P('1321', 'UTV_L', 2, 'b')));
    expect(out.startsWith('﻿| Projekt')).toBe(true);
    expect(out.split('\r\n')).toHaveLength(5);
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
  });
  it('LF-fil med en CRLF-rad: tabellen hittas och behåller LF', () => {
    const src = '---\r\ntags: tid\n---\n| Projekt | Aktivitet | Tid | Kommentar |\n|---|---|---|---|\n| 1321 | UTV_L | 1 | a |\n';
    const d = parseDay(src);
    expect(d.hasTable).toBe(true);
    expect(d.rows).toHaveLength(1);
    const out = serializeDay(addPost(d, P('1321', 'UTV_L', 2, 'b')));
    expect(out.startsWith('---\r\ntags: tid\n---\n| Projekt ')).toBe(true);
    expect(out.endsWith('| b         |\n')).toBe(true);
  });
  it('CRLF-fil med en LF-rad: tabellen hittas och behåller CRLF', () => {
    const src = 'Notering\n| Projekt | Aktivitet | Tid | Kommentar |\r\n|---|---|---|---|\r\n| 1321 | UTV_L | 1 | a |\r\n';
    const d = parseDay(src);
    expect(d.rows).toHaveLength(1);
    const out = serializeDay(addPost(d, P('1321', 'UTV_L', 2, 'b')));
    expect(out.startsWith('Notering\n| Projekt')).toBe(true);
    expect(out.split('\r\n')).toHaveLength(5);
  });
  it('rad utan inledande | hör till tabellen', () => {
    const d = parseDay('| Projekt | Aktivitet | Tid | Kommentar |\n|---|---|---|---|\n1321 | UTV_L | 1 | a\n0062 | X | 1.5 | b |\n\nText | med pipe\n');
    expect(d.rows.map((r) => r.kind)).toEqual(['post', 'invalid']);
    expect(d.after).toEqual(['', 'Text | med pipe', '']);
  });
  it('| i kommentar escapas och läses tillbaka', () => {
    const out = serializeDay(addPost(emptyDay(), P('1321', 'UTV_L', 1, 'A | B')));
    expect(out).toContain('A \\| B');
    const row = parseDay(out).rows[0];
    expect(row.kind === 'post' && row.post.kommentar).toBe('A | B');
  });
});

describe('ändra/ta bort', () => {
  const doc = parseDay(DAG_17);
  it('updatePost ändrar rätt rad', () => {
    const d = updatePost(doc, 1, P('1547-100', 'UTV_L', null), P('1547-100', 'UTV_L', 1.5));
    const row = d.rows[1];
    expect(row.kind === 'post' && row.post.tid).toBe(1.5);
  });
  it('kastar StaleRowError om raden inte längre matchar', () => {
    expect(() => updatePost(doc, 1, P('1547-100', 'UTV_L', 2), P('1547-100', 'UTV_L', 3))).toThrow(StaleRowError);
    expect(() => removePost(doc, 3, P('1547-100', 'UTV_L', null))).toThrow(StaleRowError);
    expect(() => removePost(doc, 99, P('1547-100', 'UTV_L', null))).toThrow(StaleRowError);
  });
  it('removePost tar bort bara den raden', () => {
    const d = removePost(doc, 0, P('1547-100', 'PROJEKTL_D', 2));
    expect(d.rows.map(r => r.kind)).toEqual(['post', 'post', 'empty']);
    expect(d.before).toEqual(doc.before);
  });
});
