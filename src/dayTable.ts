import type { Post } from './model';
import { formatTid, parseTid } from './tid';

export type Row =
  | { kind: 'post'; post: Post }
  | { kind: 'invalid'; raw: string; reason: string; cells: string[] }
  | { kind: 'empty'; raw: string };

export interface DayDoc {
  /** Rader före tabellen, eller hela filen om tabell saknas. Varje rad behåller ett eventuellt avslutande \r. */
  before: string[];
  hasTable: boolean;
  rows: Row[];
  /** Rader efter tabellen. */
  after: string[];
  /** Radslut för rader som pluginet själv skriver (tabellens rubrikrad avgör). */
  eol: '\n' | '\r\n';
  bom: boolean;
}

export const HEADER = ['Projekt', 'Aktivitet', 'Tid', 'Kommentar'] as const;

const BOM = String.fromCharCode(0xfeff);

export class StaleRowError extends Error {
  constructor() {
    super('Raden har ändrats sedan den lästes');
    this.name = 'StaleRowError';
  }
}

function splitCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim());
}

const unescapeCell = (c: string) => c.replace(/\\\|/g, '|');
const escapeCell = (c: string) => c.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');

function isHeader(line: string): boolean {
  if (!line.trim().startsWith('|')) return false;
  const cells = splitCells(line);
  return cells.length === HEADER.length && cells.every((c, i) => c === HEADER[i]);
}

function isSeparator(line: string | undefined): boolean {
  if (line === undefined || !line.trim().startsWith('|')) return false;
  return splitCells(line).every((c) => /^:?-+:?$/.test(c));
}

function parseRow(raw: string): Row {
  const cells = splitCells(raw);
  if (cells.every((c) => c === '')) return { kind: 'empty', raw };
  const invalid = (reason: string): Row => ({ kind: 'invalid', raw, reason, cells });
  if (cells.length !== HEADER.length) return invalid('Fel antal kolumner');
  const [projekt, aktivitet, tidCell, kommentar] = cells;
  if (!projekt) return invalid('Projekt saknas');
  if (!aktivitet) return invalid('Aktivitet saknas');
  const tid = parseTid(tidCell);
  if (!tid.ok) return invalid(tid.error);
  return { kind: 'post', post: { projekt, aktivitet, tid: tid.value, kommentar: unescapeCell(kommentar) } };
}

export function parseDay(text: string): DayDoc {
  const bom = text.startsWith(BOM);
  const body = bom ? text.slice(1) : text;
  // Dela på \n och låt ett eventuellt \r ligga kvar sist på raden, så att filer med blandade
  // radslut skrivs tillbaka byte för byte. trim() i tolkningen ignorerar \r.
  const lines = body.split('\n');
  const start = lines.findIndex((l, i) => isHeader(l) && isSeparator(lines[i + 1]));
  if (start === -1) {
    return { before: lines, hasTable: false, rows: [], after: [], eol: body.includes('\r\n') ? '\r\n' : '\n', bom };
  }
  // Som i GFM fortsätter tabellen till första tomma rad; raden behöver inte börja med |.
  let end = start + 2;
  while (end < lines.length && lines[end].trim() !== '' && lines[end].includes('|')) end++;
  return {
    before: lines.slice(0, start),
    hasTable: true,
    rows: lines.slice(start + 2, end).map(parseRow),
    after: lines.slice(end),
    eol: lines[start].endsWith('\r') ? '\r\n' : '\n',
    bom,
  };
}

function renderTable(rows: Row[], eol: DayDoc['eol']): string[] {
  const cr = eol === '\r\n' ? '\r' : '';
  const postCells = rows.flatMap((r) =>
    r.kind === 'post'
      ? [[r.post.projekt, r.post.aktivitet, r.post.tid === null ? '' : formatTid(r.post.tid), escapeCell(r.post.kommentar)]]
      : [],
  );
  const widths = HEADER.map((h, i) => Math.max(3, h.length, ...postCells.map((c) => c[i].length)));
  const line = (cells: readonly string[]) => '| ' + cells.map((c, i) => c.padEnd(widths[i])).join(' | ') + ' |' + cr;
  let next = 0;
  return [
    line(HEADER),
    '| ' + widths.map((w) => '-'.repeat(w)).join(' | ') + ' |' + cr,
    ...rows.map((r) => (r.kind === 'post' ? line(postCells[next++]) : r.raw)),
  ];
}

export function serializeDay(doc: DayDoc): string {
  const lines = doc.hasTable ? [...doc.before, ...renderTable(doc.rows, doc.eol), ...doc.after] : doc.before;
  return (doc.bom ? BOM : '') + lines.join('\n');
}

export function emptyDay(): DayDoc {
  return parseDay('');
}

export function samePost(a: Post, b: Post): boolean {
  return a.projekt === b.projekt && a.aktivitet === b.aktivitet && a.tid === b.tid && a.kommentar === b.kommentar;
}

export function addPost(doc: DayDoc, post: Post): DayDoc {
  const row: Row = { kind: 'post', post };
  if (!doc.hasTable) {
    const before = [...doc.before];
    while (before.length > 0 && before[before.length - 1].trim() === '') before.pop();
    if (before.length > 0) before.push(doc.eol === '\r\n' ? '\r' : '');
    return { ...doc, before, hasTable: true, rows: [row], after: [''] };
  }
  let insertAt = doc.rows.length;
  while (insertAt > 0 && doc.rows[insertAt - 1].kind === 'empty') insertAt--;
  return { ...doc, rows: [...doc.rows.slice(0, insertAt), row, ...doc.rows.slice(insertAt)] };
}

function assertRow(doc: DayDoc, rowIndex: number, expected: Post): void {
  const row = doc.rows[rowIndex];
  if (!row || row.kind !== 'post' || !samePost(row.post, expected)) throw new StaleRowError();
}

export function updatePost(doc: DayDoc, rowIndex: number, expected: Post, next: Post): DayDoc {
  assertRow(doc, rowIndex, expected);
  return { ...doc, rows: doc.rows.map((r, i) => (i === rowIndex ? { kind: 'post', post: next } : r)) };
}

export function removePost(doc: DayDoc, rowIndex: number, expected: Post): DayDoc {
  assertRow(doc, rowIndex, expected);
  return { ...doc, rows: doc.rows.filter((_, i) => i !== rowIndex) };
}
