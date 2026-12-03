import type { ExporteradCell, ExporteradVecka, Settings } from './model';
import { isIsoDate, mondayOf } from './dates';

/** Så många veckor minns pluginet; de senast exporterade behålls. */
export const MAX_VECKOR = 10;

/** Samma nyckel som raderna i exporten: projekt, aktivitet och trimmad kommentar. */
export function cellKey(projekt: string, aktivitet: string, kommentar: string): string {
  return [projekt, aktivitet, kommentar.trim()].join('\u0000');
}

const keyOf = (c: ExporteradCell) => `${c.datum}\u0000${cellKey(c.projekt, c.aktivitet, c.kommentar)}`;
const copyWeek = (v: ExporteradVecka): ExporteradVecka => ({ ...v, celler: v.celler.map((c) => ({ ...c })) });

/** Det som har exporterats för veckan som `date` ligger i, eller null. */
export function exportedWeek(s: Settings, date: string): ExporteradVecka | null {
  const monday = mondayOf(date);
  return s.exporterat.find((v) => v.mandag === monday) ?? null;
}

/** De senast exporterade veckorna, högst MAX_VECKOR. */
function prune(list: ExporteradVecka[]): ExporteradVecka[] {
  if (list.length <= MAX_VECKOR) return list;
  const keep = new Set([...list].sort((a, b) => b.senast.localeCompare(a.senast)).slice(0, MAX_VECKOR));
  return list.filter((v) => keep.has(v));
}

/**
 * Noterar en export. `cells` är rapportens tid för dagarna från och med `fran` (inte bara det som
 * skickades), och ersätter minnet för de dagarna. Det som har minskat eller tagits bort räknas då
 * som rättat i Swinx – det har rutan bett dig göra – så att senare ökningar inte döljs.
 */
export function rememberExport(s: Settings, date: string, cells: ExporteradCell[], fran: string, now: string): Settings {
  const monday = mondayOf(date);
  const list = s.exporterat.map(copyWeek);
  let week = list.find((v) => v.mandag === monday);
  if (!week) {
    week = { mandag: monday, senast: now, celler: [] };
    list.push(week);
  }
  week.celler = week.celler.filter((c) => c.datum < fran);
  for (const c of cells) {
    const same = week.celler.find((x) => keyOf(x) === keyOf(c));
    if (same) same.h += c.h;
    else week.celler.push({ ...c, kommentar: c.kommentar.trim() });
  }
  week.senast = now;
  return { ...s, exporterat: prune(list) };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const filled = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Minnet från data.json: trasiga veckor och celler tas bort. */
export function sanitizeExporterat(v: unknown): ExporteradVecka[] {
  if (!Array.isArray(v)) return [];
  const weeks = v.filter(isObj).flatMap((w): ExporteradVecka[] => {
    const mandag = w.mandag;
    if (typeof mandag !== 'string' || !isIsoDate(mandag) || mondayOf(mandag) !== mandag) return [];
    const celler = (Array.isArray(w.celler) ? w.celler : []).filter(isObj).flatMap((c): ExporteradCell[] => {
      const { datum, projekt, aktivitet, kommentar, h } = c;
      if (typeof datum !== 'string' || !isIsoDate(datum) || mondayOf(datum) !== mandag) return [];
      if (!filled(projekt) || !filled(aktivitet) || typeof kommentar !== 'string') return [];
      if (typeof h !== 'number' || !Number.isFinite(h) || h <= 0) return [];
      return [{ datum, projekt, aktivitet, kommentar: kommentar.trim(), h }];
    });
    return [{ mandag, senast: typeof w.senast === 'string' ? w.senast : '', celler }];
  });
  return prune(weeks);
}
