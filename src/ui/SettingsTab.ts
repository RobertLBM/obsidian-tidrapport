import { normalizePath, Notice, PluginSettingTab, Setting, type App } from 'obsidian';
import type TidrapportPlugin from '../main';
import {
  addAktivitet, addAterkommande, addProjekt, parseIntervall, removeAterkommande, removeKod, setAterkommandeIntervall,
  setAterkommandeStart, setDold, setNamn, sortByKod, toggleAterkommandeDag, updateAterkommande, type RegResult, type Typ,
} from '../registry';
import type { Aterkommande, Settings } from '../model';
import { isIsoDate, todayIso, WEEKDAY_SHORT } from '../dates';
import { formatTid, parseTid } from '../tid';
import { aktivitetOptions, projektOptions } from '../viewModel';

export class TidrapportSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: TidrapportPlugin) {
    super(app, plugin);
  }

  override display(): void {
    void this.render();
  }

  private async render(): Promise<void> {
    const used = await this.plugin.store.usedCodes();
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;

    new Setting(containerEl)
      .setName('Rapportmapp')
      .setDesc('Mappen där dagsfilerna sparas, en fil per dag i en mapp per år och vecka (ÅÅÅÅ/vVV/ÅÅÅÅ-MM-DD.md). Filer som redan finns flyttas inte om du byter mapp.')
      .addText((t) =>
        t.setValue(s.rapportmapp).onChange(async (value) => {
          const folder = normalizePath(value.trim()).replace(/\/+$/, '');
          if (!folder || folder === '/') return;
          await this.plugin.updateSettings((x) => ({ ...x, rapportmapp: folder }));
        }),
      );

    new Setting(containerEl)
      .setName('Mapp för swinx-fill')
      .setDesc('Mappen där swinx-fill.ps1 ligger. Veckofilen från "Exportera vecka … till Swinx" sparas här.')
      .addText((t) =>
        t.setPlaceholder('C:\\Git\\tools\\swinx-fill').setValue(s.swinxMapp).onChange(async (value) => {
          const folder = value.trim();
          if (!folder) return;
          await this.plugin.updateSettings((x) => ({ ...x, swinxMapp: folder }));
        }),
      );

    this.section('Projekt', 'projekt', 'Namn', used.projekt);
    this.section('Aktiviteter', 'aktivitet', 'Beskrivning', used.aktivitet);
    this.recurringEl = containerEl.createDiv();
    this.renderRecurring();
  }

  private recurringEl: HTMLElement | null = null;

  /** Ritar avsnittet utan att vänta på något, så att gamla rader aldrig hinner ta emot klick. */
  private renderRecurring(): void {
    const el = this.recurringEl;
    if (!el) return;
    el.empty();
    new Setting(el).setName('Återkommande poster').setHeading()
      .setDesc('Läggs in automatiskt när du rapporterar första gången en vald veckodag. Är mötet inställt tar du bort posten i panelen – den kommer inte tillbaka.');
    this.plugin.settings.aterkommande.forEach((a, index) => this.recurringRow(el, a, index));
    new Setting(el).addButton((b) =>
      b.setButtonText('+ Ny återkommande post').onClick(() => this.changeRecurring((x) => addAterkommande(x, todayIso()))),
    );
  }

  /**
   * Ändrar raderna (lägg till, ta bort, veckodag) och ritar om avsnittet direkt. updateSettings
   * byter inställningarna innan den väntar på att spara, så omritningen ser redan ändringen och
   * nästa klick träffar en rad med rätt index.
   */
  private changeRecurring(fn: (s: Settings) => Settings): void {
    const saving = this.plugin.updateSettings(fn);
    this.renderRecurring();
    saving.catch((e) => new Notice(`Kunde inte spara: ${e instanceof Error ? e.message : String(e)}`));
  }

  /** Sparar utan att rita om (fältet behåller fokus), och säger till om det misslyckas. */
  private save(fn: (s: Settings) => Settings): void {
    this.plugin.updateSettings(fn).catch((e) => new Notice(`Kunde inte spara: ${e instanceof Error ? e.message : String(e)}`));
  }

  private recurringRow(el: HTMLElement, a: Aterkommande, index: number): void {
    const s = this.plugin.settings;
    const update = (patch: Partial<Aterkommande>) =>
      this.plugin.updateSettings((x) => updateAterkommande(x, index, patch));
    const row = new Setting(el).setClass('tidrapport-recurring');

    const days = row.nameEl.createDiv({ cls: 'tidrapport-weekdays' });
    WEEKDAY_SHORT.forEach((namn, dag) => {
      const on = a.dagar.includes(dag);
      const b = days.createEl('button', { text: namn, cls: on ? 'is-active' : '', attr: { 'aria-pressed': String(on) } });
      b.addEventListener('click', () => this.changeRecurring((x) => toggleAterkommandeDag(x, index, dag)));
    });
    if (a.dagar.length === 0) row.setDesc('Ingen veckodag vald – posten skapas inte.');
    const error = row.descEl.createDiv({ cls: 'tidrapport-error' });

    const when = row.nameEl.createDiv({ cls: 'tidrapport-recurring-interval' });
    when.createSpan({ text: 'Intervall (veckor)' });
    const intervall = when.createEl('input', {
      type: 'number',
      attr: { min: '1', max: '52', step: '1', 'aria-label': 'Intervall i veckor, 1 = varje vecka' },
    });
    intervall.value = String(a.intervall);
    intervall.addEventListener('change', () => {
      const r = parseIntervall(intervall.value);
      if (!r.ok) {
        error.setText(r.error);
        return;
      }
      error.setText('');
      const fn = (x: Settings) => setAterkommandeIntervall(x, index, r.value, todayIso());
      // Får raden ett startdatum nu ritas den om, så att datumet syns.
      if (r.value > 1 && !this.plugin.settings.aterkommande[index]?.start) this.changeRecurring(fn);
      else this.save(fn);
    });
    when.createSpan({ text: 'från' });
    const start = when.createEl('input', { type: 'date', attr: { 'aria-label': 'Gäller från datum' } });
    start.value = a.start ?? '';
    start.addEventListener('change', () => {
      const v = start.value;
      // Ett halvifyllt datum ger tomt värde i Chromium; det får inte sparas som "inget startdatum".
      if (start.validity.badInput || (v && !isIsoDate(v))) {
        error.setText('Ange ett giltigt datum');
        return;
      }
      const res = setAterkommandeStart(this.plugin.settings, index, v || null);
      if (!res.ok) {
        error.setText(res.error);
        return;
      }
      error.setText('');
      this.save(() => res.settings);
    });

    row.addDropdown((d) => {
      for (const o of projektOptions(s, a.projekt || null)) d.addOption(o.value, o.label);
      d.setValue(a.projekt).onChange(async (v) => update({ projekt: v }));
    });
    row.addDropdown((d) => {
      for (const o of aktivitetOptions(s, a.aktivitet || null)) d.addOption(o.value, o.label);
      d.setValue(a.aktivitet).onChange(async (v) => update({ aktivitet: v }));
    });
    row.addText((t) =>
      t.setPlaceholder('Tid').setValue(a.tid === null ? '' : formatTid(a.tid)).onChange(async (v) => {
        const r = parseTid(v);
        if (!r.ok) {
          error.setText(r.error);
          return;
        }
        error.setText('');
        await update({ tid: r.value });
      }),
    );
    row.addText((t) =>
      t.setPlaceholder('Kommentar').setValue(a.kommentar).onChange(async (v) => update({ kommentar: v })),
    );
    row.addExtraButton((b) =>
      b.setIcon('trash-2').setTooltip('Ta bort').onClick(() => this.changeRecurring((x) => removeAterkommande(x, index))),
    );
  }

  private section(title: string, typ: Typ, textLabel: string, used: Set<string>): void {
    const { containerEl } = this;
    new Setting(containerEl).setName(title).setHeading()
      .setDesc('Dolda koder visas inte i rullistorna, men gamla rapporter som använder dem visas som vanligt.');

    const s = this.plugin.settings;
    const items = sortByKod(typ === 'projekt'
      ? s.projekt.map((p) => ({ kod: p.kod, text: p.namn, dold: p.dold }))
      : s.aktiviteter.map((a) => ({ kod: a.kod, text: a.beskrivning, dold: a.dold })));

    for (const item of items) {
      const isUsed = used.has(item.kod);
      new Setting(containerEl)
        .setName(item.kod)
        .setClass('tidrapport-setting-row')
        .addText((t) =>
          t.setPlaceholder(textLabel).setValue(item.text).onChange(async (value) => {
            await this.plugin.updateSettings((x) => setNamn(x, typ, item.kod, value));
          }),
        )
        .addToggle((t) =>
          t.setTooltip('Dölj i rullistorna').setValue(item.dold).onChange(async (value) => {
            await this.plugin.updateSettings((x) => setDold(x, typ, item.kod, value));
          }),
        )
        .addExtraButton((b) =>
          b.setIcon('trash-2')
            .setTooltip(isUsed ? 'Används i rapporter – dölj i stället' : 'Ta bort')
            .setDisabled(isUsed)
            .onClick(async () => {
              // Läs om användningen nu: listan från när fliken öppnades kan vara inaktuell.
              const fresh = await this.plugin.store.usedCodes();
              const r = removeKod(this.plugin.settings, typ, item.kod, typ === 'projekt' ? fresh.projekt : fresh.aktivitet);
              if (r.ok) await this.plugin.updateSettings(() => r.settings);
              else new Notice(r.error);
              await this.render();
            }),
        );
    }

    let kod = '';
    let text = '';
    const add = new Setting(containerEl).setName(typ === 'projekt' ? 'Nytt projekt' : 'Ny aktivitet');
    add.addText((t) => t.setPlaceholder('Kod').onChange((v) => (kod = v)));
    add.addText((t) => t.setPlaceholder(textLabel).onChange((v) => (text = v)));
    add.addButton((b) =>
      b.setButtonText('Lägg till').onClick(async () => {
        const r: RegResult = typ === 'projekt'
          ? addProjekt(this.plugin.settings, kod, text)
          : addAktivitet(this.plugin.settings, kod, text);
        if (!r.ok) {
          add.setDesc(r.error);
          add.descEl.addClass('tidrapport-error');
          return;
        }
        await this.plugin.updateSettings(() => r.settings);
        await this.render();
      }),
    );
  }
}
