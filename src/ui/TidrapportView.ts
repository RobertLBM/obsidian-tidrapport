import { ItemView, Notice, Platform, setIcon, TFile, type WorkspaceLeaf } from 'obsidian';
import type TidrapportPlugin from '../main';
import type { Post } from '../model';
import { removePost, StaleRowError, updatePost } from '../dayTable';
import { addDays, formatDayLabel, rollToToday, todayIso, WEEKDAY_SHORT } from '../dates';
import { formatTid, parseTid } from '../tid';
import { buildDayVM, buildWeekVM, pendingFor, type DayRowVM, type PendingRow } from '../viewModel';
import { PostModal } from './PostModal';

export const VIEW_TYPE = 'tidrapport-view';

const STALE_MESSAGE = 'Dagsfilen har ändrats. Försök igen.';

export class TidrapportView extends ItemView {
  private date = todayIso();
  /** Dagens datum vid senaste renderingen; används för att följa med över midnatt. */
  private lastToday = todayIso();
  private fill: PendingRow | null = null;
  private confirm: PendingRow | null = null;
  private pickingDate = false;
  private busy = false;
  private renderSeq = 0;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: TidrapportPlugin) {
    super(leaf);
  }

  override getViewType(): string {
    return VIEW_TYPE;
  }

  override getDisplayText(): string {
    return 'Tidrapport';
  }

  override getIcon(): string {
    return 'clock';
  }

  override async onOpen(): Promise<void> {
    await this.render();
  }

  shownDate(): string {
    return this.date;
  }

  setDate(date: string): void {
    this.date = date;
    this.fill = null;
    this.confirm = null;
    this.pickingDate = false;
    void this.render();
  }

  /** Anropas regelbundet; renderar om när datumet har passerat midnatt. */
  checkRollover(): void {
    if (todayIso() !== this.lastToday) void this.render();
  }

  async render(): Promise<void> {
    const seq = ++this.renderSeq;
    const today = todayIso();
    this.date = rollToToday(this.date, this.lastToday, today);
    this.lastToday = today;
    const date = this.date;

    const { store, settings } = this.plugin;
    const week = await store.loadWeek(date);
    if (seq !== this.renderSeq) return; // en nyare rendering är på väg
    const doc = week.get(date)!;
    const day = buildDayVM(doc, settings, date);
    const weekVM = buildWeekVM(date, week);
    const path = store.pathFor(date);
    const fileExists = this.app.vault.getAbstractFileByPath(path) instanceof TFile;

    // En påbörjad åtgärd vars post inte längre finns på samma rad avbryts.
    for (const key of ['fill', 'confirm'] as const) {
      const p = this[key];
      if (p && !day.poster.some((r) => pendingFor(p, date, r))) {
        this[key] = null;
        if (p.date === date) new Notice(STALE_MESSAGE);
      }
    }

    const root = this.contentEl;
    root.empty();
    root.addClass('tidrapport-view');

    // Datumrad
    const nav = root.createDiv({ cls: 'tidrapport-datenav' });
    // Pilarna byter vecka (samma veckodag); dagen väljer du i veckoraden nedanför.
    this.iconButton(nav, 'chevron-left', 'Föregående vecka', () => this.setDate(addDays(date, -7)));
    if (this.pickingDate) {
      const input = nav.createEl('input', { type: 'date', cls: 'tidrapport-datepicker', attr: { 'aria-label': 'Välj datum' } });
      input.value = date;
      input.addEventListener('change', () => input.value && this.setDate(input.value));
      input.addEventListener('blur', () => {
        this.pickingDate = false;
        void this.render();
      });
      input.focus();
    } else {
      const label = nav.createEl('button', { cls: 'tidrapport-datelabel clickable-icon', text: formatDayLabel(date), attr: { 'aria-label': 'Välj datum' } });
      label.addEventListener('click', () => {
        this.pickingDate = true;
        void this.render();
      });
    }
    this.iconButton(nav, 'chevron-right', 'Nästa vecka', () => this.setDate(addDays(date, 7)));
    nav.createEl('button', { text: 'Idag' }).addEventListener('click', () => this.setDate(todayIso()));

    // Veckorad
    const weekEl = root.createDiv({ cls: 'tidrapport-week' });
    const head = weekEl.createDiv({ cls: 'tidrapport-week-head' });
    head.createSpan({ text: `Vecka ${weekVM.vecka}` });
    head.createSpan({ text: `Veckan: ${formatTid(weekVM.total)} h` });
    const days = weekEl.createDiv({ cls: 'tidrapport-week-days' });
    weekVM.dagar.forEach((d, i) => {
      const btn = days.createEl('button', {
        cls: ['tidrapport-day', ...(d.date === date ? ['is-selected'] : []), ...(i > 4 ? ['is-weekend'] : [])],
        attr: { 'aria-label': `${formatDayLabel(d.date)}: ${d.total ? formatTid(d.total) + ' timmar' : 'ingen tid'}${d.ofullstandig ? ', måste kompletteras' : ''}` },
      });
      btn.createSpan({ cls: 'tidrapport-day-name', text: WEEKDAY_SHORT[i] });
      btn.createSpan({ cls: 'tidrapport-day-total', text: d.total ? formatTid(d.total) : '–' });
      if (d.ofullstandig) btn.createSpan({ cls: 'tidrapport-day-flag', text: '!' });
      btn.addEventListener('click', () => this.setDate(d.date));
    });

    // Poster
    if (day.poster.length === 0 && day.varningar.length === 0) {
      root.createDiv({ cls: 'tidrapport-empty', text: 'Ingen tid rapporterad den här dagen.' });
    } else if (day.poster.length > 0) {
      const list = root.createEl('ul', { cls: 'tidrapport-entries' });
      for (const row of day.poster) this.renderRow(list, row, date);
    }

    // Otolkbara rader
    if (day.varningar.length > 0) {
      const warn = root.createDiv({ cls: 'tidrapport-warnings' });
      warn.createDiv({ cls: 'tidrapport-warnings-title', text: 'Rader som inte kunde läsas' });
      for (const v of day.varningar) {
        const item = warn.createDiv({ cls: 'tidrapport-warning' });
        item.createEl('code', { text: v.raw });
        item.createDiv({ cls: 'tidrapport-warning-reason', text: v.reason });
      }
    }

    // Summering
    const foot = root.createDiv({ cls: 'tidrapport-footer' });
    const total = foot.createDiv({ cls: 'tidrapport-total' });
    total.createSpan({ text: 'Totalt' });
    total.createSpan({ cls: 'tidrapport-total-sum', text: `${formatTid(day.total)} h` });
    if (day.ofullstandiga > 0) {
      const n = day.ofullstandiga;
      foot.createDiv({
        cls: 'tidrapport-incomplete',
        text: `${n} ${n === 1 ? 'post är ofullständig' : 'poster är ofullständiga'} – måste kompletteras före export`,
      });
    }
    if (fileExists) {
      const link = foot.createEl('a', { cls: 'tidrapport-openfile', text: 'Öppna dagsfil', href: '#' });
      link.addEventListener('click', (e) => {
        e.preventDefault();
        void this.app.workspace.openLinkText(path, '', false);
      });
    }
    root.createEl('button', { cls: 'mod-cta tidrapport-add', text: '+ Lägg till post' })
      .addEventListener('click', () => this.plugin.openAddPost(date));
    if (Platform.isDesktopApp) {
      root.createEl('button', { cls: 'tidrapport-export-btn', text: `Exportera vecka ${weekVM.vecka} till Swinx` })
        .addEventListener('click', () => void this.plugin.exportWeek(date));
    }
  }

  private renderRow(list: HTMLElement, row: DayRowVM, date: string): void {
    const { post, rowIndex } = row;
    const pending: PendingRow = { date, rowIndex, post };
    const li = list.createEl('li', { cls: 'tidrapport-entry' });
    const l1 = li.createDiv({ cls: 'tidrapport-entry-main' });
    l1.createSpan({ cls: 'tidrapport-code', text: post.projekt });
    l1.createSpan({ cls: 'tidrapport-code tidrapport-act', text: post.aktivitet });
    l1.createSpan({ cls: 'tidrapport-spacer' });

    const filling = pendingFor(this.fill, date, row);
    let fillError: HTMLElement | null = null;
    if (filling) {
      const box = l1.createSpan({ cls: 'tidrapport-fill' });
      const input = box.createEl('input', { type: 'text', attr: { inputmode: 'decimal', placeholder: '1,5', 'aria-label': 'Tid i timmar' } });
      const ok = box.createEl('button', { text: 'OK' });
      const save = () => void this.saveFill(pending, input.value, fillError!, ok);
      ok.addEventListener('click', save);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') {
          this.fill = null;
          void this.render();
        }
      });
      window.setTimeout(() => input.focus(), 0);
    } else if (post.tid === null) {
      l1.createEl('button', { cls: 'tidrapport-addtid', text: '+ tid' }).addEventListener('click', () => {
        this.fill = pending;
        this.confirm = null;
        void this.render();
      });
    } else {
      l1.createSpan({ cls: 'tidrapport-tid', text: `${formatTid(post.tid)} h` });
    }
    this.iconButton(l1, 'pencil', 'Ändra post', () => this.edit(pending));
    this.iconButton(l1, 'trash-2', 'Ta bort post', () => {
      this.confirm = pending;
      this.fill = null;
      void this.render();
    });

    const l2 = li.createDiv({ cls: 'tidrapport-entry-sub' });
    if (post.kommentar.trim()) l2.createSpan({ cls: 'tidrapport-comment', text: post.kommentar });
    for (const s of row.saknas) l2.createSpan({ cls: 'tidrapport-chip', text: s === 'tid' ? 'saknar tid' : 'saknar kommentar' });
    if (row.okandKod) l2.createSpan({ cls: 'tidrapport-chip is-unknown', text: 'Koden finns inte i registret' });
    if (row.aterkommande) l2.createSpan({ cls: 'tidrapport-chip is-recurring', text: 'återkommande' });
    if (l2.childElementCount === 0) l2.remove();

    if (filling) fillError = li.createDiv({ cls: 'tidrapport-error' });

    if (pendingFor(this.confirm, date, row)) {
      const c = li.createDiv({ cls: 'tidrapport-confirm' });
      c.createSpan({ text: 'Ta bort posten?' });
      const yes = c.createEl('button', { cls: 'mod-warning', text: 'Ta bort' });
      yes.addEventListener('click', () => void this.remove(pending, yes));
      c.createEl('button', { text: 'Avbryt' }).addEventListener('click', () => {
        this.confirm = null;
        void this.render();
      });
    }
  }

  private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): void {
    const b = parent.createEl('button', { cls: 'clickable-icon tidrapport-icon', attr: { 'aria-label': label } });
    setIcon(b, icon);
    b.addEventListener('click', onClick);
  }

  private edit(p: PendingRow): void {
    new PostModal(this.plugin, {
      titel: 'Ändra post',
      datum: p.date,
      post: p.post,
      onSubmit: async (to: string, next: Post) => {
        if (to === p.date) await this.plugin.store.apply(p.date, (d) => updatePost(d, p.rowIndex, p.post, next));
        else await this.plugin.store.movePost(p.date, p.rowIndex, p.post, to, next);
        this.setDate(to);
      },
    }).open();
  }

  private async saveFill(p: PendingRow, value: string, errorEl: HTMLElement, button: HTMLButtonElement): Promise<void> {
    if (this.busy) return;
    const r = parseTid(value);
    if (!r.ok || r.value === null) {
      errorEl.setText(r.ok ? 'Ange en tid' : r.error);
      return;
    }
    const tid = r.value;
    button.disabled = true;
    this.fill = null;
    await this.mutate(() => this.plugin.store.apply(p.date, (d) => updatePost(d, p.rowIndex, p.post, { ...p.post, tid })));
    void this.render();
  }

  private async remove(p: PendingRow, button: HTMLButtonElement): Promise<void> {
    if (this.busy) return;
    button.disabled = true;
    this.confirm = null;
    await this.mutate(() => this.plugin.store.apply(p.date, (d) => removePost(d, p.rowIndex, p.post)));
    void this.render();
  }

  /** Kör en skrivning i taget, så att ett dubbelklick inte kan träffa en likadan grannrad. */
  private async mutate(action: () => Promise<void>): Promise<void> {
    this.busy = true;
    try {
      await action();
    } catch (e) {
      if (e instanceof StaleRowError) new Notice(STALE_MESSAGE);
      else new Notice(`Kunde inte spara: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy = false;
    }
  }
}
