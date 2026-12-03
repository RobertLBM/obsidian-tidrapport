import type { Post } from './model';
import { addPost, emptyDay, parseDay, removePost, samePost, serializeDay, StaleRowError, type DayDoc } from './dayTable';
import { isIsoDate, isoWeek, isoWeekYear, weekDates } from './dates';

/** Det lilla av valvet som lagringen behöver. Gör DayStore testbar utan Obsidian. */
export interface VaultPort {
  read(path: string): Promise<string | null>;
  /** Atomisk läs-ändra-skriv av en befintlig fil. */
  modify(path: string, fn: (text: string) => string): Promise<void>;
  /** Skapar en ny fil, och mappen vid behov. */
  create(path: string, text: string): Promise<void>;
  /** Flyttar en fil (länkar följer med) och skapar målmappen vid behov. */
  rename(from: string, to: string): Promise<void>;
  /** Sökvägar till .md-filer i mappen och alla undermappar. */
  listMarkdown(folder: string): Promise<string[]>;
}

export class DayStore {
  /**
   * @param recurring Återkommande poster som läggs in före den första posten när en dagsfil skapas.
   */
  constructor(
    private readonly vault: VaultPort,
    private readonly folder: () => string,
    private readonly recurring: (date: string, first: Post) => Post[] = () => [],
  ) {}

  /** `<rapportmapp>/<år>/v<VV>/<datum>.md`; året är veckans ISO-år. */
  pathFor(date: string): string {
    const week = String(isoWeek(date)).padStart(2, '0');
    return `${this.folder()}/${isoWeekYear(date)}/v${week}/${date}.md`;
  }

  /** Sant bara för dagsfilen på sin rätta plats. */
  isReportPath(path: string): boolean {
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (!name.endsWith('.md')) return false;
    const date = name.slice(0, -'.md'.length);
    return isIsoDate(date) && path === this.pathFor(date);
  }

  async load(date: string): Promise<DayDoc> {
    const text = await this.vault.read(this.pathFor(date));
    return text === null ? emptyDay() : parseDay(text);
  }

  async apply(date: string, change: (doc: DayDoc) => DayDoc): Promise<void> {
    const path = this.pathFor(date);
    if ((await this.vault.read(path)) === null) {
      await this.vault.create(path, serializeDay(change(emptyDay())));
    } else {
      await this.vault.modify(path, (text) => serializeDay(change(parseDay(text))));
    }
  }

  /**
   * Lägger till en post. Skapas dagsfilen nu (dagens första rapportering) läggs dagens återkommande
   * poster in först. Finns filen redan läggs bara posten till.
   */
  async addPost(date: string, post: Post): Promise<void> {
    const path = this.pathFor(date);
    if ((await this.vault.read(path)) === null) {
      const posts = [...this.recurring(date, post), post];
      await this.vault.create(path, serializeDay(posts.reduce((d, p) => addPost(d, p), emptyDay())));
    } else {
      await this.vault.modify(path, (text) => serializeDay(addPost(parseDay(text), post)));
    }
  }

  /** Flyttar en post till ett annat datum. Inget skrivs om raden inte längre matchar. */
  async movePost(from: string, rowIndex: number, expected: Post, to: string, next: Post): Promise<void> {
    const row = (await this.load(from)).rows[rowIndex];
    if (!row || row.kind !== 'post' || !samePost(row.post, expected)) throw new StaleRowError();
    await this.addPost(to, next);
    await this.apply(from, (d) => removePost(d, rowIndex, expected));
  }

  async loadWeek(date: string): Promise<Map<string, DayDoc>> {
    const dates = weekDates(date);
    const docs = await Promise.all(dates.map((d) => this.load(d)));
    return new Map(dates.map((d, i) => [d, docs[i]]));
  }

  /**
   * Flyttar dagsfiler som ligger fel i rapportmappen (t.ex. direkt i mappen, från före mapparna per
   * år och vecka) till sin rätta plats. Finns det redan en fil på målet flyttas ingenting för den.
   * Sökvägarna i svaret är de gamla. En fil som inte går att flytta (t.ex. låst av synkning) hamnar i
   * `failed`, och resten flyttas ändå.
   */
  async tidy(): Promise<{ moved: string[]; conflicts: string[]; failed: { path: string; message: string }[] }> {
    const paths = (await this.vault.listMarkdown(this.folder())).sort();
    const taken = new Set(paths);
    const moved: string[] = [];
    const conflicts: string[] = [];
    const failed: { path: string; message: string }[] = [];
    for (const path of paths) {
      const date = path.slice(path.lastIndexOf('/') + 1, -'.md'.length);
      if (!isIsoDate(date) || this.isReportPath(path)) continue;
      const to = this.pathFor(date);
      if (taken.has(to)) {
        conflicts.push(path);
        continue;
      }
      try {
        await this.vault.rename(path, to);
      } catch (e) {
        failed.push({ path, message: e instanceof Error ? e.message : String(e) });
        continue;
      }
      taken.delete(path);
      taken.add(to);
      moved.push(path);
    }
    return { moved, conflicts, failed };
  }

  async usedCodes(): Promise<{ projekt: Set<string>; aktivitet: Set<string> }> {
    const projekt = new Set<string>();
    const aktivitet = new Set<string>();
    const add = (p: string | undefined, a: string | undefined) => {
      if (p) projekt.add(p);
      if (a) aktivitet.add(a);
    };
    const paths = (await this.vault.listMarkdown(this.folder())).filter((p) => this.isReportPath(p));
    for (const path of paths) {
      const text = await this.vault.read(path);
      if (text === null) continue;
      for (const row of parseDay(text).rows) {
        if (row.kind === 'post') add(row.post.projekt, row.post.aktivitet);
        else if (row.kind === 'invalid') add(row.cells[0], row.cells[1]);
      }
    }
    return { projekt, aktivitet };
  }
}
