export type TidResult = { ok: true; value: number | null } | { ok: false; error: string };

export function parseTid(raw: string): TidResult {
  const s = raw.trim();
  if (s === '') return { ok: true, value: null };
  if (s.includes('.')) return { ok: false, error: 'Använd kommatecken som decimaltecken, t.ex. 1,5' };
  if (!/^\d+(,\d+)?$/.test(s)) return { ok: false, error: 'Ange tid i timmar, t.ex. 2 eller 1,5' };
  const value = Number(s.replace(',', '.'));
  if (value <= 0) return { ok: false, error: 'Tiden måste vara större än 0' };
  if (value > 24) return { ok: false, error: 'Högst 24 timmar per post' };
  if (!Number.isInteger(value * 2)) return { ok: false, error: 'Bara hel- och halvtimmar' };
  return { ok: true, value };
}

export function formatTid(value: number): string {
  return String(value).replace('.', ',');
}
