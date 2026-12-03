import type { Aktivitet, Aterkommande, Post, Projekt, Settings } from './model';
import { formatTid, parseTid } from './tid';
import { isIsoDate } from './dates';
import { sanitizeExporterat } from './exportMemory';

export type Typ = 'projekt' | 'aktivitet';
export type RegResult = { ok: true; settings: Settings } | { ok: false; error: string };

const AKTIVITETER = [
  'PROJEKTL_D', 'UTV_L', 'UTV_F', 'UTVUH_I', 'UTVBUG_I', 'UTVNY_I', 'UTRED_I',
  'UTRED_D', 'INST_I', 'INST_D', 'FRISKV_I', 'SPEC_D', 'INTMÖT_I', 'KUNDMÖT_D',
];

export const DEFAULT_SETTINGS: Settings = {
  rapportmapp: 'Tidsrapportering',
  projekt: [
    { kod: '0020', namn: 'Verksamhetsutveckling', dold: false },
    { kod: '0062', namn: 'Friskvård', dold: false },
    { kod: '1547-100', namn: '', dold: false },
    { kod: '1321', namn: '', dold: false },
  ],
  aktiviteter: AKTIVITETER.map((kod) => ({ kod, beskrivning: '', dold: false })),
  senast: { projekt: null, aktivitet: null },
  swinxMapp: 'C:\\Git\\tools\\swinx-fill',
  aterkommande: [],
  exporterat: [],
};

const cloneAterkommande = (a: Aterkommande): Aterkommande => ({ ...a, dagar: [...a.dagar] });

const clone = (s: Settings): Settings => ({
  rapportmapp: s.rapportmapp,
  projekt: s.projekt.map((p) => ({ ...p })),
  aktiviteter: s.aktiviteter.map((a) => ({ ...a })),
  senast: { ...s.senast },
  swinxMapp: s.swinxMapp,
  aterkommande: s.aterkommande.map(cloneAterkommande),
  exporterat: s.exporterat.map((v) => ({ ...v, celler: v.celler.map((c) => ({ ...c })) })),
});

/** Giltiga veckodagar (0–6), utan dubbletter och i ordning. */
const sanitizeDagar = (v: unknown): number[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
    : [];

/** En sparad tid godtas bara om den följer samma regler som formuläret. */
const validTid = (v: unknown): number | null => {
  if (typeof v !== 'number') return null;
  const r = parseTid(formatTid(v));
  return r.ok ? r.value : null;
};

const MAX_INTERVALL = 52;
const validIntervall = (v: unknown): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_INTERVALL ? v : 1;

/** Intervall i veckor från ett textfält: ett heltal 1–52. */
export function parseIntervall(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const s = raw.trim();
  const n = /^\d+$/.test(s) ? Number(s) : NaN;
  return n >= 1 && n <= MAX_INTERVALL ? { ok: true, value: n } : { ok: false, error: `Ange ett heltal 1–${MAX_INTERVALL}` };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
const strOrNull = (v: unknown) => (typeof v === 'string' ? v : null);

/** Bygger inställningar från sparad data; saknade eller trasiga fält får standardvärden. */
export function mergeSettings(loaded: unknown): Settings {
  const s = clone(DEFAULT_SETTINGS);
  if (!isObj(loaded)) return s;
  if (typeof loaded.rapportmapp === 'string' && loaded.rapportmapp.trim()) s.rapportmapp = loaded.rapportmapp;
  if (typeof loaded.swinxMapp === 'string' && loaded.swinxMapp.trim()) s.swinxMapp = loaded.swinxMapp;
  if (Array.isArray(loaded.projekt)) {
    s.projekt = loaded.projekt
      .filter((p): p is Record<string, unknown> => isObj(p) && typeof p.kod === 'string')
      .map((p) => ({ kod: p.kod as string, namn: str(p.namn, ''), dold: p.dold === true }));
  }
  if (Array.isArray(loaded.aktiviteter)) {
    s.aktiviteter = loaded.aktiviteter
      .filter((a): a is Record<string, unknown> => isObj(a) && typeof a.kod === 'string')
      .map((a) => ({ kod: a.kod as string, beskrivning: str(a.beskrivning, ''), dold: a.dold === true }));
  }
  if (isObj(loaded.senast)) {
    s.senast = { projekt: strOrNull(loaded.senast.projekt), aktivitet: strOrNull(loaded.senast.aktivitet) };
  }
  if (Array.isArray(loaded.aterkommande)) {
    s.aterkommande = loaded.aterkommande.filter(isObj).map((a) => {
      const start = typeof a.start === 'string' && isIsoDate(a.start) ? a.start : null;
      // Utan startdatum gäller posten varje vecka; visa det i stället för ett intervall som inte används.
      return {
        dagar: sanitizeDagar(a.dagar),
        intervall: start ? validIntervall(a.intervall) : 1,
        start,
        projekt: str(a.projekt, ''),
        aktivitet: str(a.aktivitet, ''),
        tid: validTid(a.tid),
        kommentar: str(a.kommentar, ''),
      };
    });
  }
  s.exporterat = sanitizeExporterat(loaded.exporterat);
  return s;
}

/** Byter intervall. Ett intervall över 1 behöver ett startdatum; saknas det blir det `today`. */
export function setAterkommandeIntervall(s: Settings, index: number, intervall: number, today: string): Settings {
  const current = s.aterkommande[index];
  if (!current) return clone(s);
  const every = validIntervall(intervall);
  return updateAterkommande(s, index, { intervall: every, start: every > 1 && !current.start ? today : current.start });
}

/** Byter startdatum. Det går inte att tömma så länge intervallet är över 1. */
export function setAterkommandeStart(s: Settings, index: number, start: string | null): RegResult {
  const current = s.aterkommande[index];
  if (current && !start && current.intervall > 1) return { ok: false, error: 'Ett intervall över 1 behöver ett startdatum' };
  return { ok: true, settings: updateAterkommande(s, index, { start }) };
}

/**
 * Gör en sparad post återkommande. Finns redan en likadan som gäller varje vecka (samma projekt,
 * aktivitet och kommentar) läggs veckodagarna till på den, annars skapas en ny från och med `date`.
 */
export function aterkommandeFromPost(s: Settings, date: string, post: Post, dagar: number[], intervall: number): Settings {
  const next = clone(s);
  const days = sanitizeDagar(dagar);
  const every = validIntervall(intervall);
  const kommentar = post.kommentar.trim();
  const same = every === 1
    ? next.aterkommande.find((a) => a.intervall === 1 && a.projekt === post.projekt && a.aktivitet === post.aktivitet
      && a.kommentar.trim() === kommentar)
    : undefined;
  if (same) {
    same.dagar = sanitizeDagar([...same.dagar, ...days]);
    if (same.start !== null && date < same.start) same.start = date;
    return next;
  }
  next.aterkommande.push({
    dagar: days, intervall: every, start: date, projekt: post.projekt, aktivitet: post.aktivitet, tid: post.tid, kommentar,
  });
  return next;
}

/** Lägger till en pausad återkommande post (ingen veckodag), varje vecka från och med `today`. */
export function addAterkommande(s: Settings, today: string): Settings {
  const next = clone(s);
  next.aterkommande.push({
    dagar: [],
    intervall: 1,
    start: today,
    projekt: sortByKod(s.projekt).find((p) => !p.dold)?.kod ?? '',
    aktivitet: sortByKod(s.aktiviteter).find((a) => !a.dold)?.kod ?? '',
    tid: null,
    kommentar: '',
  });
  return next;
}

export function updateAterkommande(s: Settings, index: number, patch: Partial<Aterkommande>): Settings {
  const next = clone(s);
  const current = next.aterkommande[index];
  if (current) next.aterkommande[index] = cloneAterkommande({ ...current, ...patch });
  return next;
}

/** Slår av eller på en veckodag utifrån de aktuella inställningarna, inte en äldre kopia av raden. */
export function toggleAterkommandeDag(s: Settings, index: number, dag: number): Settings {
  const current = s.aterkommande[index];
  if (!current) return clone(s);
  const dagar = current.dagar.includes(dag)
    ? current.dagar.filter((d) => d !== dag)
    : [...current.dagar, dag].sort((a, b) => a - b);
  return updateAterkommande(s, index, { dagar });
}

export function removeAterkommande(s: Settings, index: number): Settings {
  const next = clone(s);
  next.aterkommande.splice(index, 1);
  return next;
}

const listOf = (s: Settings, typ: Typ): (Projekt | Aktivitet)[] => (typ === 'projekt' ? s.projekt : s.aktiviteter);

export function validateKod(s: Settings, typ: Typ, kod: string): string | null {
  const k = kod.trim();
  if (!k) return 'Ange en kod';
  if (/[|\r\n]/.test(k)) return 'Koden får inte innehålla | eller radbrytningar';
  if (listOf(s, typ).some((x) => x.kod.toLowerCase() === k.toLowerCase())) return 'Koden finns redan';
  return null;
}

export function addProjekt(s: Settings, kod: string, namn: string): RegResult {
  const error = validateKod(s, 'projekt', kod);
  if (error) return { ok: false, error };
  const next = clone(s);
  next.projekt.push({ kod: kod.trim(), namn: namn.trim(), dold: false });
  return { ok: true, settings: next };
}

export function addAktivitet(s: Settings, kod: string, beskrivning: string): RegResult {
  const error = validateKod(s, 'aktivitet', kod);
  if (error) return { ok: false, error };
  const next = clone(s);
  next.aktiviteter.push({ kod: kod.trim(), beskrivning: beskrivning.trim(), dold: false });
  return { ok: true, settings: next };
}

/** Sätter namn (projekt) eller beskrivning (aktivitet). Koden går inte att ändra. */
export function setNamn(s: Settings, typ: Typ, kod: string, text: string): Settings {
  const next = clone(s);
  if (typ === 'projekt') next.projekt.forEach((p) => { if (p.kod === kod) p.namn = text.trim(); });
  else next.aktiviteter.forEach((a) => { if (a.kod === kod) a.beskrivning = text.trim(); });
  return next;
}

export function setDold(s: Settings, typ: Typ, kod: string, dold: boolean): Settings {
  const next = clone(s);
  listOf(next, typ).forEach((x) => { if (x.kod === kod) x.dold = dold; });
  return next;
}

export function removeKod(s: Settings, typ: Typ, kod: string, used: Set<string>): RegResult {
  if (used.has(kod)) return { ok: false, error: 'Koden används i rapporter. Dölj den i stället.' };
  if (s.aterkommande.some((a) => (typ === 'projekt' ? a.projekt : a.aktivitet) === kod)) {
    return { ok: false, error: 'Koden används i en återkommande post. Dölj den i stället.' };
  }
  const next = clone(s);
  if (typ === 'projekt') next.projekt = next.projekt.filter((p) => p.kod !== kod);
  else next.aktiviteter = next.aktiviteter.filter((a) => a.kod !== kod);
  return { ok: true, settings: next };
}

/** En sorterad kopia, alfabetiskt på kod enligt svensk ordning (Å Ä Ö sist). */
export function sortByKod<T extends { kod: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => a.kod.localeCompare(b.kod, 'sv'));
}

export const projektLabel = (p: Projekt) => (p.namn ? `${p.kod} – ${p.namn}` : p.kod);
export const aktivitetLabel = (a: Aktivitet) => (a.beskrivning ? `${a.kod} – ${a.beskrivning}` : a.kod);
