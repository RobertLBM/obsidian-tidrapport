import type { ExporteradCell, Settings } from './model';
import type { DayDoc } from './dayTable';
import { isoWeek, isoWeekYear, weekDates, WEEKDAY_SHORT } from './dates';
import { formatTid } from './tid';
import { cellKey, exportedWeek } from './exportMemory';

/** En cell i Swinx Veckorapport: timmar och Åtgärd-text. */
export interface SwinxCell {
  h: number;
  text: string;
}

export interface SwinxRow {
  projekt: string;
  aktivitet: string;
  /** Måndag–söndag; null är en tom dag. */
  cells: (SwinxCell | null)[];
}

/** En vecka i formatet som swinx-fill.ps1 läser (se skriptets README.md). */
export interface SwinxWeek {
  week: number;
  year: number;
  /** `off` listas av skriptet under "Hoppar över". */
  days: { d: string; off?: string }[];
  rows: SwinxRow[];
}

export interface ExportProblem {
  /** Dagen felet gäller, eller null när det gäller hela veckan. */
  date: string | null;
  text: string;
}

/** Vad som ska exporteras: från och med vilken dag, och bara det som inte redan har exporterats. */
export interface ExportVal {
  fran: string;
  baraNytt: boolean;
}

export type ExportResult =
  | {
    ok: true;
    week: SwinxWeek;
    total: number;
    sundayCells: number;
    /** Det som exporteras. */
    cells: ExporteradCell[];
    /** Rapportens tid från startdagen – det Swinx ska ha efter exporten; sparas som minne. */
    minne: ExporteradCell[];
    /** Datum med minst en exporterad cell. */
    dagar: string[];
  }
  | { ok: false; problems: ExportProblem[] };

const SUNDAY = 6;
const SKIPPED = 'före startdagen';

/** 'Ons 18/11'; `i` är veckodagens index (0 = måndag). */
export function dayLabel(date: string, i: number): string {
  const [, m, d] = date.split('-').map(Number);
  return `${WEEKDAY_SHORT[i]} ${d}/${m}`;
}

/** Nyckel för en dag och en kombination av projekt, aktivitet och kommentar (från cellKey). */
const dayKey = (date: string, key: string) => `${date}\u0000${key}`;

/** Exporterade timmar per dag och nyckel. */
function exportedHours(s: Settings, date: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of exportedWeek(s, date)?.celler ?? []) {
    const k = dayKey(c.datum, cellKey(c.projekt, c.aktivitet, c.kommentar));
    out.set(k, (out.get(k) ?? 0) + c.h);
  }
  return out;
}

/**
 * Gör om veckans dagsfiler till en Swinx-vecka. En rad per unik kombination av Projekt,
 * Aktivitet och Kommentar; samma kommentar samma dag summeras. Inget fält får vara tomt,
 * så ofullständiga poster, otolkbara rader och okända koder ger fel i stället för en fil.
 *
 * Dagar före `val.fran` hoppas över helt. Med `val.baraNytt` får varje cell bara det som är mer än
 * det som redan har exporterats (minnet i inställningarna).
 */
export function buildSwinxWeek(date: string, docs: Map<string, DayDoc>, s: Settings, val?: ExportVal): ExportResult {
  const dates = weekDates(date);
  const { fran, baraNytt } = val ?? { fran: dates[0], baraNytt: false };
  const projekt = new Set(s.projekt.map((p) => p.kod));
  const aktiviteter = new Set(s.aktiviteter.map((a) => a.kod));
  const exported = baraNytt ? exportedHours(s, date) : new Map<string, number>();
  const problems: ExportProblem[] = [];
  // Summerade timmar per nyckel och dag, i den ordning nycklarna först förekommer.
  const sums = new Map<string, { projekt: string; aktivitet: string; text: string; h: number[] }>();

  dates.forEach((d, day) => {
    if (d < fran) return;
    for (const row of docs.get(d)?.rows ?? []) {
      if (row.kind === 'invalid') {
        problems.push({ date: d, text: `Raden kunde inte läsas: ${row.raw.replace(/\r$/, '')}` });
        continue;
      }
      if (row.kind !== 'post') continue;
      const { projekt: p, aktivitet: a, tid } = row.post;
      const text = row.post.kommentar.trim();
      const name = `${p} / ${a}`;
      const missing = [...(tid === null ? ['tid'] : []), ...(text ? [] : ['kommentar'])];
      if (missing.length) problems.push({ date: d, text: `${name} saknar ${missing.join(' och ')}` });
      if (!projekt.has(p)) problems.push({ date: d, text: `${name}: projektet finns inte i registret` });
      if (!aktiviteter.has(a)) problems.push({ date: d, text: `${name}: aktiviteten finns inte i registret` });
      if (tid === null || !text) continue;

      const key = cellKey(p, a, text);
      let sum = sums.get(key);
      if (!sum) {
        sum = { projekt: p, aktivitet: a, text, h: dates.map(() => 0) };
        sums.set(key, sum);
      }
      sum.h[day] += tid;
    }
  });

  const rows: SwinxRow[] = [];
  const cells: ExporteradCell[] = [];
  const minne: ExporteradCell[] = [];
  for (const [key, sum] of sums) {
    const row: SwinxRow = { projekt: sum.projekt, aktivitet: sum.aktivitet, cells: dates.map(() => null) };
    dates.forEach((d, day) => {
      if (sum.h[day] > 0) minne.push({ datum: d, projekt: sum.projekt, aktivitet: sum.aktivitet, kommentar: sum.text, h: sum.h[day] });
      const h = sum.h[day] - (exported.get(dayKey(d, key)) ?? 0);
      if (h <= 0) return;
      row.cells[day] = { h, text: sum.text };
      cells.push({ datum: d, projekt: sum.projekt, aktivitet: sum.aktivitet, kommentar: sum.text, h });
      if (h > 24) {
        problems.push({ date: d, text: `${sum.projekt} / ${sum.aktivitet} "${sum.text}": ${formatTid(h)} h samma dag, högst 24` });
      }
    });
    if (row.cells.some((c) => c)) rows.push(row);
  }

  if (problems.length) {
    // Stabil sortering: dag för dag, och inom dagen i radordning.
    return { ok: false, problems: problems.sort((x, y) => (x.date ?? '').localeCompare(y.date ?? '')) };
  }
  if (rows.length === 0) {
    const from = fran > dates[0] ? ` från och med ${dayLabel(fran, dates.indexOf(fran))}` : '';
    const text = baraNytt ? `Inget nytt att exportera${from}` : from ? `Inga poster att exportera${from}` : 'Veckan har inga poster att exportera';
    return { ok: false, problems: [{ date: null, text }] };
  }

  return {
    ok: true,
    week: {
      week: isoWeek(date),
      year: isoWeekYear(date),
      days: dates.map((d, i) => (d < fran ? { d: dayLabel(d, i), off: SKIPPED } : { d: dayLabel(d, i) })),
      rows,
    },
    total: cells.reduce((t, c) => t + c.h, 0),
    sundayCells: rows.filter((r) => r.cells[SUNDAY]).length,
    cells,
    minne,
    dagar: dates.filter((d) => cells.some((c) => c.datum === d)),
  };
}

export interface ExportOverview {
  /** Sju dagar: timmar som inte har exporterats ("nytt") och timmar som har exporterats. */
  dagar: { date: string; nytt: number; exporterat: number }[];
  /** Timmar som exporteras med valet. */
  belopp: number;
  varningar: string[];
  /** När veckan senast exporterades ('ÅÅÅÅ-MM-DDTHH:MM'), eller null. */
  senast: string | null;
}

/**
 * Underlaget för rutan före exporten. Aktuell tid räknar alla poster med tid, även ofullständiga,
 * så att rutan visar samma sak som panelen; kontrollen görs av buildSwinxWeek.
 */
export function exportOverview(date: string, docs: Map<string, DayDoc>, s: Settings, val: ExportVal): ExportOverview {
  const dates = weekDates(date);
  const label = (d: string) => dayLabel(d, dates.indexOf(d));
  const memory = exportedWeek(s, date);
  const exported = exportedHours(s, date);
  const current = new Map<string, number>();
  for (const d of dates) {
    for (const row of docs.get(d)?.rows ?? []) {
      if (row.kind !== 'post' || row.post.tid === null) continue;
      const k = dayKey(d, cellKey(row.post.projekt, row.post.aktivitet, row.post.kommentar));
      current.set(k, (current.get(k) ?? 0) + row.post.tid);
    }
  }
  const onDay = (d: string, m: Map<string, number>) => [...m].filter(([k]) => k.startsWith(dayKey(d, '')));
  const sum = (list: number[]) => list.reduce((t, h) => t + h, 0);

  const dagar = dates.map((d) => ({
    date: d,
    nytt: sum(onDay(d, current).map(([k, h]) => Math.max(0, h - (exported.get(k) ?? 0)))),
    exporterat: sum(onDay(d, exported).map(([, h]) => h)),
  }));
  const chosen = dagar.filter((x) => x.date >= val.fran);
  const belopp = sum(chosen.map((x) => (val.baraNytt ? x.nytt : sum(onDay(x.date, current).map(([, h]) => h)))));

  const varningar: string[] = [];
  const seen = new Set<string>();
  for (const c of [...(memory?.celler ?? [])].sort((a, b) => a.datum.localeCompare(b.datum))) {
    // Utan krysset exporteras dagarna från startdagen om på nytt; där gäller varningen för dubbletter.
    if (!val.baraNytt && c.datum >= val.fran) continue;
    const k = dayKey(c.datum, cellKey(c.projekt, c.aktivitet, c.kommentar));
    if (seen.has(k)) continue;
    seen.add(k);
    const exp = exported.get(k) ?? 0;
    const cur = current.get(k) ?? 0;
    if (cur >= exp) continue;
    const name = `${label(c.datum)}: ${c.projekt} / ${c.aktivitet} "${c.kommentar}"`;
    // Från startdagen tar exportens minne efter rapporten (rememberExport); det ska varningen säga.
    const chosenDay = c.datum >= val.fran;
    varningar.push(cur === 0
      ? `${name}: ${formatTid(exp)} h exporterades men finns inte längre i rapporten. Ta bort i Swinx${chosenDay ? '; efter exporten räknas det som borttaget' : ''}.`
      : `${name}: ${formatTid(exp - cur)} h mindre än det som exporterades. Rätta för hand i Swinx${chosenDay ? '; efter exporten räknas det som rättat' : ''}.`);
  }
  const twice = sum(chosen.map((x) => x.exporterat));
  if (!val.baraNytt && twice > 0) {
    varningar.push(`${formatTid(twice)} h från och med ${label(val.fran)} är redan exporterade och kommer in två gånger om de finns kvar i Swinx.`);
  }
  for (const x of dagar) {
    if (x.date < val.fran && x.nytt > 0) {
      varningar.push(`${label(x.date)}: ${formatTid(x.nytt)} h har inte exporterats och ligger före startdagen.`);
    }
  }
  return { dagar, belopp, varningar, senast: memory?.senast ?? null };
}

export function swinxFileName(w: SwinxWeek): string {
  return `${w.year}-v${String(w.week).padStart(2, '0')}-weeks.json`;
}

export function swinxJson(w: SwinxWeek): string {
  return JSON.stringify([w], null, 1) + '\n';
}

/** Windows-sökväg i mappen; ett avslutande \ eller / i mappnamnet tas bort. */
export function swinxPath(folder: string, name: string): string {
  return `${folder.trim().replace(/[\\/]+$/, '')}\\${name}`;
}

export function swinxCommand(folder: string, w: SwinxWeek): string {
  return `powershell -ExecutionPolicy Bypass -File "${swinxPath(folder, 'swinx-fill.ps1')}" ` +
    `-Week ${w.week} -Year ${w.year} -DataFile "${swinxPath(folder, swinxFileName(w))}"`;
}
