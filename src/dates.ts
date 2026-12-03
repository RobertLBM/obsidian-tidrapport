const DAY_MS = 86_400_000;
const WEEKDAYS = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export const WEEKDAY_SHORT: readonly string[] = ['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön'];

const pad = (n: number) => String(n).padStart(2, '0');

function toUtc(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Dagens datum enligt lokal tid. */
export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(date: string, n: number): string {
  return fromUtc(new Date(toUtc(date).getTime() + n * DAY_MS));
}

export function mondayOf(date: string): string {
  return addDays(date, -((toUtc(date).getUTCDay() + 6) % 7));
}

/** Antal hela veckor från `from`s vecka till `to`s vecka (negativt om `to` ligger före). */
export function weeksBetween(from: string, to: string): number {
  return Math.round((toUtc(mondayOf(to)).getTime() - toUtc(mondayOf(from)).getTime()) / (7 * DAY_MS));
}

/** Veckodagens index, 0 = måndag … 6 = söndag. */
export function weekdayIndex(date: string): number {
  return (toUtc(date).getUTCDay() + 6) % 7;
}

export function weekDates(date: string): string[] {
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function isoWeek(date: string): number {
  const thursday = toUtc(addDays(mondayOf(date), 3));
  const jan1 = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.floor((thursday.getTime() - jan1) / DAY_MS / 7) + 1;
}

/** ISO-veckoåret: året som veckans torsdag ligger i (2027-01-01 hör till vecka 53 år 2026). */
export function isoWeekYear(date: string): number {
  return toUtc(addDays(mondayOf(date), 3)).getUTCFullYear();
}

export function formatDayLabel(date: string): string {
  const d = toUtc(date);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** En vy som visade "idag" följer med till nästa dag; en vy som visar ett annat datum står kvar. */
export function rollToToday(shown: string, todayAtLastRender: string, today: string): string {
  return shown === todayAtLastRender ? today : shown;
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return fromUtc(toUtc(s)) === s;
}

/** Lokal tid som 'ÅÅÅÅ-MM-DDTHH:MM', t.ex. när en vecka senast exporterades. */
export function nowStamp(now: Date = new Date()): string {
  return `${todayIso(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** '2026-11-18T12:38' → '18/11 kl. 12.38'; något annat ger tom text. */
export function formatStamp(stamp: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(stamp);
  if (!m || !isIsoDate(m[1])) return '';
  const [, month, day] = m[1].split('-').map(Number);
  return `${day}/${month} kl. ${m[2]}.${m[3]}`;
}
