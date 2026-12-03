import type { Aktivitet, Post, Projekt, Settings } from './model';
import { samePost, type DayDoc } from './dayTable';
import { parseTid } from './tid';
import { isIsoDate, isoWeek, weekDates } from './dates';
import { aktivitetLabel, projektLabel, sortByKod } from './registry';
import { isRecurring } from './recurring';

export type Saknas = 'tid' | 'kommentar';

export interface DayRowVM {
  rowIndex: number;
  post: Post;
  saknas: Saknas[];
  okandKod: boolean;
  /** Posten motsvarar en återkommande post för dagens veckodag. */
  aterkommande: boolean;
}

export interface DayVM {
  poster: DayRowVM[];
  varningar: { rowIndex: number; raw: string; reason: string }[];
  total: number;
  ofullstandiga: number;
}

export interface WeekVM {
  vecka: number;
  dagar: { date: string; total: number; ofullstandig: boolean }[];
  total: number;
}

export interface PostFormInput {
  datum: string;
  projekt: string;
  aktivitet: string;
  tid: string;
  kommentar: string;
}

export type FormResult =
  | { ok: true; datum: string; post: Post }
  | { ok: false; errors: Partial<Record<'datum' | 'projekt' | 'aktivitet' | 'tid', string>> };

/** Värdet för "+ Nytt projekt…" / "+ Ny aktivitet…" i rullistorna. */
export const NY = '__new';

/** En påbörjad tvåstegsåtgärd i panelen (+ tid, ta bort), knuten till posten och inte bara radnumret. */
export interface PendingRow {
  date: string;
  rowIndex: number;
  post: Post;
}

/** Sant om den påbörjade åtgärden fortfarande gäller just den här raden. */
export function pendingFor(pending: PendingRow | null, date: string, row: DayRowVM): boolean {
  return !!pending && pending.date === date && pending.rowIndex === row.rowIndex && samePost(pending.post, row.post);
}

function saknas(p: Post): Saknas[] {
  const s: Saknas[] = [];
  if (p.tid === null) s.push('tid');
  if (!p.kommentar.trim()) s.push('kommentar');
  return s;
}

export function buildDayVM(doc: DayDoc, s: Settings, date?: string): DayVM {
  const projekt = new Set(s.projekt.map((p) => p.kod));
  const aktiviteter = new Set(s.aktiviteter.map((a) => a.kod));
  const vm: DayVM = { poster: [], varningar: [], total: 0, ofullstandiga: 0 };
  doc.rows.forEach((row, rowIndex) => {
    if (row.kind === 'invalid') vm.varningar.push({ rowIndex, raw: row.raw.replace(/\r$/, ''), reason: row.reason });
    if (row.kind !== 'post') return;
    const s2 = saknas(row.post);
    vm.poster.push({
      rowIndex,
      post: row.post,
      saknas: s2,
      okandKod: !projekt.has(row.post.projekt) || !aktiviteter.has(row.post.aktivitet),
      aterkommande: date ? isRecurring(date, s.aterkommande, row.post) : false,
    });
    vm.total += row.post.tid ?? 0;
    if (s2.length) vm.ofullstandiga++;
  });
  return vm;
}

export function buildWeekVM(date: string, docs: Map<string, DayDoc>): WeekVM {
  const dagar = weekDates(date).map((d) => {
    const rows = docs.get(d)?.rows ?? [];
    const posts = rows.flatMap((r) => (r.kind === 'post' ? [r.post] : []));
    return {
      date: d,
      total: posts.reduce((sum, p) => sum + (p.tid ?? 0), 0),
      // Otolkbara rader måste också rättas före export.
      ofullstandig: posts.some((p) => saknas(p).length > 0) || rows.some((r) => r.kind === 'invalid'),
    };
  });
  return { vecka: isoWeek(date), dagar, total: dagar.reduce((sum, d) => sum + d.total, 0) };
}

export function validatePostForm(input: PostFormInput): FormResult {
  const errors: Partial<Record<'datum' | 'projekt' | 'aktivitet' | 'tid', string>> = {};
  if (!isIsoDate(input.datum)) errors.datum = 'Ange ett giltigt datum';
  if (!input.projekt || input.projekt === NY) errors.projekt = 'Välj ett projekt';
  if (!input.aktivitet || input.aktivitet === NY) errors.aktivitet = 'Välj en aktivitet';
  const tid = parseTid(input.tid);
  if (!tid.ok) errors.tid = tid.error;
  if (Object.keys(errors).length || !tid.ok) return { ok: false, errors };
  return {
    ok: true,
    datum: input.datum,
    post: {
      projekt: input.projekt,
      aktivitet: input.aktivitet,
      tid: tid.value,
      kommentar: input.kommentar.replace(/\r?\n/g, ' ').trim(),
    },
  };
}

function options<T extends Projekt | Aktivitet>(list: T[], current: string | null, label: (x: T) => string) {
  const opts = sortByKod(list).filter((x) => !x.dold).map((x) => ({ value: x.kod, label: label(x) }));
  if (current && !opts.some((o) => o.value === current)) {
    const hidden = list.find((x) => x.kod === current);
    opts.push({ value: current, label: hidden ? `${label(hidden)} (dold)` : `${current} (okänd)` });
  }
  return opts;
}

export const projektOptions = (s: Settings, current: string | null) => options(s.projekt, current, projektLabel);
export const aktivitetOptions = (s: Settings, current: string | null) => options(s.aktiviteter, current, aktivitetLabel);
