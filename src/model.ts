export interface Post {
  projekt: string;
  aktivitet: string;
  tid: number | null;
  kommentar: string;
}

export interface Projekt {
  kod: string;
  namn: string;
  dold: boolean;
}

export interface Aktivitet {
  kod: string;
  beskrivning: string;
  dold: boolean;
}

export interface Settings {
  rapportmapp: string;
  projekt: Projekt[];
  aktiviteter: Aktivitet[];
  senast: { projekt: string | null; aktivitet: string | null };
  /** Mappen där swinx-fill.ps1 ligger; veckoexporten sparas där. */
  swinxMapp: string;
  aterkommande: Aterkommande[];
  /** Det som har exporterats till Swinx, de senaste veckorna. */
  exporterat: ExporteradVecka[];
}

/** Timmar som har exporterats för en dag och en kombination av projekt, aktivitet och kommentar. */
export interface ExporteradCell {
  datum: string;
  projekt: string;
  aktivitet: string;
  kommentar: string;
  h: number;
}

export interface ExporteradVecka {
  /** Veckans måndag (ISO-datum). */
  mandag: string;
  /** Senaste exporten, lokal tid 'ÅÅÅÅ-MM-DDTHH:MM'. */
  senast: string;
  celler: ExporteradCell[];
}

/** En post som läggs in automatiskt när dagsfilen skapas en vald veckodag. */
export interface Aterkommande {
  /** Veckodagar, 0 = måndag … 6 = söndag. Tom lista = pausad. */
  dagar: number[];
  /** Antal veckor mellan gångerna: 1 = varje vecka, 2 = varannan. */
  intervall: number;
  /** Gäller från och med detta datum; veckorna räknas från dess vecka. null = alla datum, varje vecka. */
  start: string | null;
  projekt: string;
  aktivitet: string;
  tid: number | null;
  kommentar: string;
}
