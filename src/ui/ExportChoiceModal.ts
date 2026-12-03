import { Modal, type App } from 'obsidian';
import type { DayDoc } from '../dayTable';
import type { Settings } from '../model';
import { formatStamp, isoWeek, weekDates, WEEKDAY_SHORT } from '../dates';
import { formatTid } from '../tid';
import { dayLabel, exportOverview, type ExportVal } from '../swinxExport';

export interface ExportChoiceOptions {
  date: string;
  docs: Map<string, DayDoc>;
  settings: Settings;
  onExport: (val: ExportVal) => void;
}

/** Rutan före exporten: startdag, "Bara det som inte har exporterats", vad som är nytt och varningar. */
export class ExportChoiceModal extends Modal {
  constructor(app: App, private readonly opts: ExportChoiceOptions) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, opts } = this;
    const dates = weekDates(opts.date);
    const val: ExportVal = { fran: dates[0], baraNytt: true };
    this.titleEl.setText(`Exportera vecka ${isoWeek(opts.date)} till Swinx`);
    contentEl.addClass('tidrapport-modal', 'tidrapport-export');

    const overview = () => exportOverview(opts.date, opts.docs, opts.settings, val);
    const first = overview();
    const stamp = first.senast === null ? null : formatStamp(first.senast);
    contentEl.createEl('p', {
      cls: 'tidrapport-help',
      text: stamp === null ? 'Inget exporterat än den här veckan.' : stamp ? `Senast exporterat ${stamp}` : 'Veckan har exporterats tidigare.',
    });

    // Nytt och exporterat per dag ändras inte av valen nedan.
    const table = contentEl.createEl('table', { cls: 'tidrapport-export-days' });
    const head = table.createEl('tr');
    head.createEl('th');
    dates.forEach((d, i) => head.createEl('th', { text: WEEKDAY_SHORT[i], attr: { title: dayLabel(d, i) } }));
    const line = (title: string, pick: (x: { nytt: number; exporterat: number }) => number) => {
      const tr = table.createEl('tr');
      tr.createEl('th', { text: title });
      for (const x of first.dagar) tr.createEl('td', { text: pick(x) ? formatTid(pick(x)) : '–' });
    };
    line('Nytt', (x) => x.nytt);
    line('Exporterat', (x) => x.exporterat);

    const choice = contentEl.createDiv({ cls: 'tidrapport-export-choice' });
    const from = choice.createEl('label', { cls: 'tidrapport-export-from', text: 'Från och med' });
    const select = from.createEl('select');
    dates.forEach((d, i) => select.createEl('option', { value: d, text: dayLabel(d, i) }));
    select.value = val.fran;
    const check = choice.createEl('label', { cls: 'tidrapport-check' });
    const only = check.createEl('input', { type: 'checkbox' });
    only.checked = val.baraNytt;
    check.appendText('Bara det som inte har exporterats');

    const warnings = contentEl.createEl('ul', { cls: 'tidrapport-export-warnings' });
    const actions = contentEl.createDiv({ cls: 'tidrapport-modal-actions' });
    actions.createEl('button', { text: 'Avbryt' }).addEventListener('click', () => this.close());
    const go = actions.createEl('button', { cls: 'mod-cta' });
    go.addEventListener('click', () => {
      this.close();
      opts.onExport({ ...val });
    });

    const update = () => {
      const o = overview();
      warnings.empty();
      for (const w of o.varningar) warnings.createEl('li', { text: w });
      go.disabled = o.belopp <= 0;
      go.setText(o.belopp > 0 ? `Exportera ${formatTid(o.belopp)} h` : 'Inget att exportera');
    };
    select.addEventListener('change', () => {
      val.fran = select.value;
      update();
    });
    only.addEventListener('change', () => {
      val.baraNytt = only.checked;
      update();
    });
    update();
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
