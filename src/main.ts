import { debounce, MarkdownView, Notice, Platform, Plugin, type TAbstractFile, type WorkspaceLeaf } from 'obsidian';
import type { Settings } from './model';
import { mergeSettings } from './registry';
import { DayStore } from './store';
import { ObsidianVaultPort } from './obsidianVault';
import { recurringFor } from './recurring';
import { isoWeek, nowStamp, todayIso, weekDates } from './dates';
import { buildSwinxWeek, dayLabel, swinxCommand, swinxFileName, swinxJson, type ExportVal } from './swinxExport';
import { nodeFs, writeSwinxFile, type FsPort } from './swinxFile';
import { rememberExport } from './exportMemory';
import { ExportChoiceModal } from './ui/ExportChoiceModal';
import { ExportModal } from './ui/ExportModal';
import { PostModal } from './ui/PostModal';
import { TidrapportView, VIEW_TYPE } from './ui/TidrapportView';
import { TidrapportSettingTab } from './ui/SettingsTab';

export default class TidrapportPlugin extends Plugin {
  override settings!: Settings;
  store!: DayStore;

  private readonly refreshSoon = debounce(() => this.refreshViews(), 200, true);

  override async onload(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
    this.store = new DayStore(
      new ObsidianVaultPort(this.app),
      () => this.settings.rapportmapp,
      (date, first) => recurringFor(date, this.settings.aterkommande, first),
    );

    this.registerView(VIEW_TYPE, (leaf) => new TidrapportView(leaf, this));
    this.addSettingTab(new TidrapportSettingTab(this.app, this));
    this.addRibbonIcon('clock', 'Tidrapport', () => void this.activateView());

    this.addCommand({
      id: 'lagg-till-tidpost',
      name: 'Lägg till tidpost',
      callback: () => this.openAddPost(todayIso()),
    });
    this.addCommand({
      id: 'oppna-tidrapport',
      name: 'Öppna tidrapport',
      callback: () => void this.activateView(),
    });
    this.addCommand({
      id: 'exportera-vecka',
      name: 'Exportera veckan till Swinx',
      callback: () => void this.exportWeek(this.shownDate() ?? todayIso()),
    });

    const onChange = (file: TAbstractFile, oldPath?: string) => {
      if (this.store.isReportPath(file.path) || (oldPath && this.store.isReportPath(oldPath))) this.refreshSoon();
    };
    this.registerEvent(this.app.vault.on('create', (f) => onChange(f)));
    this.registerEvent(this.app.vault.on('modify', (f) => onChange(f)));
    this.registerEvent(this.app.vault.on('delete', (f) => onChange(f)));
    this.registerEvent(this.app.vault.on('rename', (f, oldPath) => onChange(f, oldPath)));

    // Flytta dagsfiler till mappar per år och vecka när valvet är inläst.
    this.app.workspace.onLayoutReady(() => void this.tidyReports());

    // Följ med över midnatt även om Obsidian står öppet (t.ex. efter viloläge).
    this.registerInterval(window.setInterval(() => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        if (leaf.view instanceof TidrapportView) leaf.view.checkRollover();
      }
    }, 60_000));
  }

  async updateSettings(fn: (s: Settings) => Settings): Promise<void> {
    this.settings = fn(this.settings);
    await this.saveData(this.settings);
    this.refreshViews();
  }

  /** Flyttar dagsfiler som ligger fel till sin mapp för år och vecka, och säger vad som hände. */
  private async tidyReports(): Promise<void> {
    try {
      const { moved, conflicts, failed } = await this.store.tidy();
      if (moved.length) {
        new Notice(`Tidrapport: flyttade ${moved.length} ${moved.length === 1 ? 'dagsfil' : 'dagsfiler'} till mappar per år och vecka.`);
      }
      if (conflicts.length) {
        new Notice(`Tidrapport: de här filerna flyttades inte, det finns redan en fil för samma datum i veckomappen: ${conflicts.join(', ')}`, 0);
      }
      if (failed.length) {
        const list = failed.map((f) => `${f.path} (${f.message})`).join(', ');
        new Notice(`Tidrapport: de här filerna gick inte att flytta och visas inte i panelen förrän de har flyttats. Pluginet försöker igen nästa gång Obsidian startar: ${list}`, 0);
      }
    } catch (e) {
      new Notice(`Tidrapport: kunde inte flytta dagsfilerna till mappar per år och vecka: ${e instanceof Error ? e.message : String(e)}`, 0);
    }
  }

  openAddPost(datum: string): void {
    new PostModal(this, {
      titel: 'Ny tidpost',
      datum,
      onSubmit: async (d, post) => {
        await this.store.addPost(d, post);
        this.refreshViews();
      },
    }).open();
  }

  /** Öppnar rutan där du väljer vad som ska exporteras. */
  async exportWeek(date: string): Promise<void> {
    const fs = Platform.isDesktopApp ? nodeFs() : null;
    if (!fs) {
      new Notice('Exporten fungerar bara i Obsidian på datorn.');
      return;
    }
    await this.saveOpenReports(date);
    new ExportChoiceModal(this.app, {
      date,
      docs: await this.store.loadWeek(date),
      settings: this.settings,
      onExport: (val) => void this.runExport(fs, date, val),
    }).open();
  }

  /** Skriver Swinx-filen och minns vad som exporterades, eller visar vad som måste rättas först. */
  private async runExport(fs: FsPort, date: string, val: ExportVal): Promise<void> {
    // Läs om veckan: rapporterna kan ha ändrats medan rutan var öppen.
    await this.saveOpenReports(date);
    const r = buildSwinxWeek(date, await this.store.loadWeek(date), this.settings, val);
    if (!r.ok) {
      new ExportModal(this.app, {
        kind: 'problems',
        week: isoWeek(date),
        problems: r.problems,
        onGoTo: (d) => void this.activateView(d),
      }).open();
      return;
    }
    const folder = this.settings.swinxMapp;
    let path: string;
    try {
      path = await writeSwinxFile(fs, folder, swinxFileName(r.week), swinxJson(r.week));
    } catch (e) {
      new Notice(`Kunde inte spara exportfilen: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    try {
      await this.updateSettings((s) => rememberExport(s, date, r.minne, val.fran, nowStamp()));
    } catch (e) {
      new Notice(`Filen sparades, men pluginet kunde inte komma ihåg exporten: ${e instanceof Error ? e.message : String(e)}`);
    }
    const dates = weekDates(date);
    new ExportModal(this.app, {
      kind: 'done',
      dagar: r.dagar.map((d) => dayLabel(d, dates.indexOf(d))),
      week: r.week,
      total: r.total,
      sundayCells: r.sundayCells,
      path,
      command: swinxCommand(folder, r.week),
    }).open();
  }

  /**
   * Sparar öppna dagsfiler för veckan. Editorn sparar först efter ett par sekunder, och exporten
   * läser från disk – annars kan en nyss rättad kommentar saknas i filen till Swinx.
   */
  private async saveOpenReports(date: string): Promise<void> {
    const paths = new Set(weekDates(date).map((d) => this.store.pathFor(d)));
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.file && paths.has(view.file.path)) await view.save();
    }
  }

  /** Datumet som panelen visar, eller null om panelen inte är öppen. */
  private shownDate(): string | null {
    const view = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
    return view instanceof TidrapportView ? view.shownDate() : null;
  }

  async activateView(date: string = todayIso()): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? null;
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
    if (leaf.view instanceof TidrapportView) leaf.view.setDate(date);
  }

  refreshViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof TidrapportView) void leaf.view.render();
    }
  }
}
