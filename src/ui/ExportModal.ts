import { Modal, Notice, type App } from 'obsidian';
import { formatDayLabel } from '../dates';
import { formatTid } from '../tid';
import type { ExportProblem, SwinxWeek } from '../swinxExport';

export type ExportModalContent =
  | { kind: 'problems'; week: number; problems: ExportProblem[]; onGoTo: (date: string) => void }
  | { kind: 'done'; dagar: string[]; week: SwinxWeek; total: number; sundayCells: number; path: string; command: string };

/** Visar antingen det som måste rättas före export, eller den sparade filen och kommandot. */
export class ExportModal extends Modal {
  constructor(app: App, private readonly content: ExportModalContent) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, content: c } = this;
    contentEl.addClass('tidrapport-modal', 'tidrapport-export');

    if (c.kind === 'problems') {
      this.titleEl.setText(`Vecka ${c.week} kan inte exporteras än`);
      contentEl.createEl('p', { text: 'Rätta det här först. Ingen fil har sparats.' });
      const list = contentEl.createEl('ul', { cls: 'tidrapport-export-problems' });
      for (const p of c.problems) {
        const li = list.createEl('li');
        const date = p.date;
        if (!date) {
          li.setText(p.text);
          continue;
        }
        const link = li.createEl('a', { href: '#', text: `${formatDayLabel(date)}: ${p.text}` });
        link.addEventListener('click', (e) => {
          e.preventDefault();
          this.close();
          c.onGoTo(date);
        });
      }
      return;
    }

    const n = c.week.rows.length;
    this.titleEl.setText(`Vecka ${c.week.week} exporterad`);
    contentEl.createEl('p', {
      text: `${c.dagar.join(', ')} – ${n} ${n === 1 ? 'rad' : 'rader'}, ${formatTid(c.total)} h. Sparad i ${c.path}`,
    });
    contentEl.createEl('pre', { cls: 'tidrapport-command' }).createEl('code', { text: c.command });
    contentEl.createEl('p', {
      cls: 'tidrapport-help',
      text: `Öppna Veckorapport på vecka ${c.week.week} i Swinx innan du kör. Lägg till -Rows 1 för att prova en rad först.`,
    });
    contentEl.createEl('p', {
      cls: 'tidrapport-help',
      text: 'Pluginet räknar nu det här som exporterat. Kör du inte skriptet nu: kryssa ur "Bara det som inte har exporterats" nästa gång.',
    });
    if (c.sundayCells > 0) {
      contentEl.createEl('p', { cls: 'tidrapport-help', text: 'Söndagens Åtgärd fyller du i för hand i Swinx.' });
    }
    const actions = contentEl.createDiv({ cls: 'tidrapport-modal-actions' });
    actions.createEl('button', { text: 'Stäng' }).addEventListener('click', () => this.close());
    actions.createEl('button', { cls: 'mod-cta', text: 'Kopiera kommando' }).addEventListener('click', () => {
      navigator.clipboard.writeText(c.command).then(
        () => new Notice('Kommandot är kopierat'),
        () => new Notice('Kunde inte kopiera kommandot. Markera det och kopiera för hand.'),
      );
    });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
