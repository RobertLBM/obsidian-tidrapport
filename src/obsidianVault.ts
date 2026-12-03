import { normalizePath, TFile, type App } from 'obsidian';
import type { VaultPort } from './store';

export class ObsidianVaultPort implements VaultPort {
  constructor(private readonly app: App) {}

  private file(path: string): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(normalizePath(path));
    return f instanceof TFile ? f : null;
  }

  async read(path: string): Promise<string | null> {
    const f = this.file(path);
    return f ? this.app.vault.read(f) : null;
  }

  async modify(path: string, fn: (text: string) => string): Promise<void> {
    const f = this.file(path);
    if (!f) throw new Error(`Filen finns inte: ${path}`);
    await this.app.vault.process(f, fn);
  }

  /** Skapar mapparna som `path` ska ligga i. */
  private async ensureFolders(path: string): Promise<void> {
    const parts = path.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const folder = parts.slice(0, i).join('/');
      if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    }
  }

  async create(path: string, text: string): Promise<void> {
    const normalized = normalizePath(path);
    await this.ensureFolders(normalized);
    await this.app.vault.create(normalized, text);
  }

  async rename(from: string, to: string): Promise<void> {
    const f = this.file(from);
    if (!f) throw new Error(`Filen finns inte: ${from}`);
    const normalized = normalizePath(to);
    await this.ensureFolders(normalized);
    await this.app.fileManager.renameFile(f, normalized);
  }

  async listMarkdown(folder: string): Promise<string[]> {
    const prefix = normalizePath(folder) + '/';
    return this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix)).map((f) => f.path);
  }
}
