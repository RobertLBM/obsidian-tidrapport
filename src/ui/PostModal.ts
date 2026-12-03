import { Modal, Notice } from 'obsidian';
import type TidrapportPlugin from '../main';
import type { Post } from '../model';
import { StaleRowError } from '../dayTable';
import { formatTid, parseTid } from '../tid';
import { addAktivitet, addProjekt, aterkommandeFromPost, parseIntervall } from '../registry';
import { isIsoDate, weekdayIndex, WEEKDAY_SHORT } from '../dates';
import { aktivitetOptions, NY, projektOptions, validatePostForm } from '../viewModel';

export interface PostModalOptions {
  titel: string;
  datum: string;
  post?: Post;
  onSubmit: (datum: string, post: Post) => Promise<void>;
}

interface Field {
  wrap: HTMLElement;
  error: HTMLElement;
}

export class PostModal extends Modal {
  private datum!: HTMLInputElement;
  private projekt!: HTMLSelectElement;
  private aktivitet!: HTMLSelectElement;
  private tid!: HTMLInputElement;
  private kommentar!: HTMLInputElement;
  private errors: Record<'datum' | 'projekt' | 'aktivitet' | 'tid', HTMLElement> = {} as never;
  private saving = false;
  private recurring: { on: HTMLInputElement; dagar: Set<number>; intervall: HTMLInputElement; error: HTMLElement } | null = null;

  constructor(private readonly plugin: TidrapportPlugin, private readonly opts: PostModalOptions) {
    super(plugin.app);
  }

  override onOpen(): void {
    const { contentEl, opts } = this;
    const s = this.plugin.settings;
    this.titleEl.setText(opts.titel);
    contentEl.addClass('tidrapport-modal');
    const form = contentEl.createEl('form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.submit();
    });

    const datum = this.field(form, 'Datum', 'tidrapport-datum');
    this.datum = datum.wrap.createEl('input', { type: 'date', attr: { id: 'tidrapport-datum' } });
    this.datum.value = opts.datum;
    this.errors.datum = datum.error;

    const projekt = this.field(form, 'Projekt', 'tidrapport-projekt');
    this.projekt = projekt.wrap.createEl('select', { attr: { id: 'tidrapport-projekt' } });
    this.errors.projekt = projekt.error;
    const ps = s.senast.projekt;
    const startProjekt = opts.post?.projekt ?? (ps && projektOptions(s, null).some((o) => o.value === ps) ? ps : null);
    this.fillProjekt(startProjekt);
    this.newRow(projekt.wrap, this.projekt, true);

    const aktivitet = this.field(form, 'Aktivitet', 'tidrapport-aktivitet');
    this.aktivitet = aktivitet.wrap.createEl('select', { attr: { id: 'tidrapport-aktivitet' } });
    this.errors.aktivitet = aktivitet.error;
    const as = s.senast.aktivitet;
    const startAktivitet = opts.post?.aktivitet ?? (as && aktivitetOptions(s, null).some((o) => o.value === as) ? as : null);
    this.fillAktivitet(startAktivitet);
    this.newRow(aktivitet.wrap, this.aktivitet, false);

    const tid = this.field(form, 'Tid (timmar)', 'tidrapport-tid', 'Hel- eller halvtimmar. Lämna tomt om du fyller i senare.');
    this.tid = tid.wrap.createEl('input', {
      type: 'text',
      attr: { id: 'tidrapport-tid', inputmode: 'decimal', placeholder: 't.ex. 1,5', autocomplete: 'off' },
    });
    this.tid.value = opts.post?.tid == null ? '' : formatTid(opts.post.tid);
    this.errors.tid = tid.error;
    this.tid.addEventListener('input', () => {
      const r = parseTid(this.tid.value);
      this.showError('tid', r.ok ? '' : r.error);
    });

    const kommentar = this.field(form, 'Kommentar', 'tidrapport-kommentar', 'Får vara tom nu, men måste fyllas i före export.');
    this.kommentar = kommentar.wrap.createEl('input', {
      type: 'text',
      attr: { id: 'tidrapport-kommentar', placeholder: 'Vad gjorde du?', autocomplete: 'off' },
    });
    this.kommentar.value = opts.post?.kommentar ?? '';

    // Bara för nya poster: vid ändring är det oklart om ändringen ska gälla mötet framöver.
    if (!opts.post) this.recurringField(form);

    const actions = form.createDiv({ cls: 'tidrapport-modal-actions' });
    actions.createEl('button', { text: 'Avbryt', type: 'button' }).addEventListener('click', () => this.close());
    actions.createEl('button', { text: 'Spara', type: 'submit', cls: 'mod-cta' });

    this.projekt.focus();
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  /** Etikett, en behållare för kontrollen (`wrap`), valfri hjälptext och felrad – i den ordningen. */
  private field(parent: HTMLElement, label: string, id: string, help?: string): Field {
    const outer = parent.createDiv({ cls: 'tidrapport-field' });
    outer.createEl('label', { text: label, attr: { for: id } });
    const wrap = outer.createDiv({ cls: 'tidrapport-control' });
    if (help) outer.createSpan({ cls: 'tidrapport-help', text: help });
    const error = outer.createSpan({ cls: 'tidrapport-error', attr: { role: 'alert' } });
    return { wrap, error };
  }

  private fillProjekt(value: string | null): void {
    const opts = projektOptions(this.plugin.settings, value);
    this.fill(this.projekt, opts, value, '+ Nytt projekt…');
  }

  private fillAktivitet(value: string | null): void {
    const opts = aktivitetOptions(this.plugin.settings, value);
    this.fill(this.aktivitet, opts, value, '+ Ny aktivitet…');
  }

  private fill(select: HTMLSelectElement, opts: { value: string; label: string }[], value: string | null, nyLabel: string): void {
    select.empty();
    for (const o of opts) select.createEl('option', { value: o.value, text: o.label });
    select.createEl('option', { value: NY, text: nyLabel });
    select.value = value && opts.some((o) => o.value === value) ? value : (opts[0]?.value ?? NY);
  }

  /** Inline-rad för att lägga till ett nytt projekt eller en ny aktivitet i registret. */
  private newRow(wrap: HTMLElement, select: HTMLSelectElement, isProjekt: boolean): void {
    const row = wrap.createDiv({ cls: 'tidrapport-newrow' });
    row.hide();
    const kod = row.createEl('input', { type: 'text', attr: { placeholder: 'Kod', 'aria-label': 'Ny kod', autocomplete: 'off' } });
    const namn = isProjekt
      ? row.createEl('input', { type: 'text', attr: { placeholder: 'Namn (valfritt)', 'aria-label': 'Namn', autocomplete: 'off' } })
      : null;
    const add = row.createEl('button', { text: 'Lägg till', type: 'button' });
    const error = wrap.createSpan({ cls: 'tidrapport-error' });

    // Felraden från ett tidigare försök att spara ("Välj en aktivitet") gäller inte längre när
    // något väljs eller läggs till, så den töms här och inte bara vid nästa Spara.
    const field = isProjekt ? 'projekt' : 'aktivitet';

    select.addEventListener('change', () => {
      const show = select.value === NY;
      row.toggle(show);
      error.setText('');
      if (!show) this.showError(field, '');
      if (show) kod.focus();
    });

    const submit = async () => {
      const r = isProjekt
        ? addProjekt(this.plugin.settings, kod.value, namn?.value ?? '')
        : addAktivitet(this.plugin.settings, kod.value, '');
      if (!r.ok) {
        error.setText(r.error);
        kod.focus();
        return;
      }
      await this.plugin.updateSettings(() => r.settings);
      const value = kod.value.trim();
      if (isProjekt) this.fillProjekt(value);
      else this.fillAktivitet(value);
      kod.value = '';
      if (namn) namn.value = '';
      error.setText('');
      this.showError(field, '');
      row.hide();
      (isProjekt ? this.aktivitet : this.tid).focus();
    };
    add.addEventListener('click', () => void submit());
    for (const input of [kod, namn]) {
      input?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void submit();
        }
      });
    }
  }

  /** Kryssrutan "Gör återkommande" med veckodagar (postens veckodag förvald) och intervall. */
  private recurringField(form: HTMLElement): void {
    const outer = form.createDiv({ cls: 'tidrapport-field' });
    const label = outer.createEl('label', { cls: 'tidrapport-check' });
    const on = label.createEl('input', { type: 'checkbox' });
    label.appendText('Gör återkommande');
    const box = outer.createDiv({ cls: 'tidrapport-recurring-box' });
    box.hide();

    const dagar = new Set<number>(isIsoDate(this.datum.value) ? [weekdayIndex(this.datum.value)] : []);
    let touched = false;
    const days = box.createDiv({ cls: 'tidrapport-weekdays' });
    const buttons = WEEKDAY_SHORT.map((namn, dag) => {
      const b = days.createEl('button', { text: namn, type: 'button' });
      b.addEventListener('click', () => {
        touched = true;
        if (dagar.has(dag)) dagar.delete(dag);
        else dagar.add(dag);
        paint();
      });
      return b;
    });
    const paint = () =>
      buttons.forEach((b, dag) => {
        b.toggleClass('is-active', dagar.has(dag));
        b.setAttr('aria-pressed', String(dagar.has(dag)));
      });
    paint();
    // Följ datumet så länge du inte själv har valt dagar.
    this.datum.addEventListener('change', () => {
      if (touched || !isIsoDate(this.datum.value)) return;
      dagar.clear();
      dagar.add(weekdayIndex(this.datum.value));
      paint();
    });

    const iv = box.createDiv({ cls: 'tidrapport-recurring-interval' });
    iv.createEl('label', { text: 'Intervall (veckor)', attr: { for: 'tidrapport-intervall' } });
    const intervall = iv.createEl('input', {
      type: 'number',
      attr: { id: 'tidrapport-intervall', min: '1', max: '52', step: '1' },
    });
    intervall.value = '1';
    box.createSpan({
      cls: 'tidrapport-help',
      text: '1 = varje vecka, 2 = varannan vecka. Gäller från postens datum och kan ändras under Inställningar → Tidrapport.',
    });
    const error = box.createSpan({ cls: 'tidrapport-error', attr: { role: 'alert' } });
    on.addEventListener('change', () => box.toggle(on.checked));
    this.recurring = { on, dagar, intervall, error };
  }

  /** Den återkommande posten som ska skapas, null om rutan inte är ikryssad, eller 'fel'. */
  private recurringChoice(): { dagar: number[]; intervall: number } | null | 'fel' {
    const r = this.recurring;
    if (!r || !r.on.checked) return null;
    const iv = parseIntervall(r.intervall.value);
    const message = !iv.ok ? iv.error : r.dagar.size === 0 ? 'Välj minst en veckodag' : '';
    r.error.setText(message);
    return iv.ok && !message ? { dagar: [...r.dagar], intervall: iv.value } : 'fel';
  }

  private showError(key: keyof PostModal['errors'], message: string): void {
    this.errors[key].setText(message);
  }

  private async submit(): Promise<void> {
    if (this.saving) return;
    const r = validatePostForm({
      datum: this.datum.value,
      projekt: this.projekt.value,
      aktivitet: this.aktivitet.value,
      tid: this.tid.value,
      kommentar: this.kommentar.value,
    });
    for (const key of ['datum', 'projekt', 'aktivitet', 'tid'] as const) {
      this.showError(key, r.ok ? '' : (r.errors[key] ?? ''));
    }
    const rec = this.recurringChoice();
    if (!r.ok || rec === 'fel') return;
    this.saving = true;
    try {
      await this.opts.onSubmit(r.datum, r.post);
      // Den återkommande posten skapas först när posten har sparats.
      await this.plugin.updateSettings((s) => {
        const next = { ...s, senast: { projekt: r.post.projekt, aktivitet: r.post.aktivitet } };
        return rec ? aterkommandeFromPost(next, r.datum, r.post, rec.dagar, rec.intervall) : next;
      });
      this.close();
    } catch (e) {
      if (e instanceof StaleRowError) {
        new Notice('Dagsfilen har ändrats. Försök igen.');
        this.close();
        this.plugin.refreshViews();
      } else {
        new Notice(`Kunde inte spara: ${e instanceof Error ? e.message : String(e)}`);
      }
    } finally {
      this.saving = false;
    }
  }
}
