import type { Aterkommande, Post } from './model';
import { weekdayIndex, weeksBetween } from './dates';

/**
 * Sant om definitionen gäller datumet: rätt veckodag, projekt och aktivitet ifyllda, inte före
 * startdatumet, och en vecka som går jämnt upp med intervallet räknat från startveckan.
 */
export function appliesOn(a: Aterkommande, date: string): boolean {
  if (!a.projekt || !a.aktivitet || !a.dagar.includes(weekdayIndex(date))) return false;
  if (!a.start) return true;
  if (date < a.start) return false;
  return weeksBetween(a.start, date) % a.intervall === 0;
}

/**
 * Sant om posten är samma sak som definitionen: samma projekt och aktivitet, och samma kommentar
 * när definitionen har en. En definition utan projekt eller aktivitet matchar aldrig.
 */
export function matchesRecurring(a: Aterkommande, p: Post): boolean {
  if (!a.projekt || !a.aktivitet) return false;
  if (a.projekt !== p.projekt || a.aktivitet !== p.aktivitet) return false;
  const kommentar = a.kommentar.trim();
  return !kommentar || kommentar === p.kommentar.trim();
}

const onDay = (date: string) => (a: Aterkommande) => appliesOn(a, date);

/** Posterna som läggs in när dagsfilen skapas, utom den som den nya posten redan motsvarar. */
export function recurringFor(date: string, list: Aterkommande[], first: Post): Post[] {
  return list
    .filter(onDay(date))
    .filter((a) => !matchesRecurring(a, first))
    .map((a) => ({ projekt: a.projekt, aktivitet: a.aktivitet, tid: a.tid, kommentar: a.kommentar.trim() }));
}

/** Sant om posten motsvarar en återkommande definition för datumets veckodag. */
export function isRecurring(date: string, list: Aterkommande[], p: Post): boolean {
  return list.filter(onDay(date)).some((a) => matchesRecurring(a, p));
}
