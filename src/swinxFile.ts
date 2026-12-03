import { swinxPath } from './swinxExport';

/** Det lilla av filsystemet som exporten behöver. Gör skrivningen testbar utan Node. */
export interface FsPort {
  stat(path: string): Promise<{ isDirectory(): boolean }>;
  writeFile(path: string, data: string): Promise<void>;
}

/** Skriver exportfilen i mappen och returnerar dess sökväg. Mappen skapas aldrig. */
export async function writeSwinxFile(fs: FsPort, folder: string, name: string, json: string): Promise<string> {
  const dir = folder.trim();
  let isDir = false;
  try {
    isDir = (await fs.stat(dir)).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) throw new Error(`Mappen ${dir} finns inte`);
  const path = swinxPath(dir, name);
  await fs.writeFile(path, json);
  return path;
}

interface NodeFsPromises {
  stat(path: string): Promise<{ isDirectory(): boolean }>;
  writeFile(path: string, data: string, encoding: 'utf8'): Promise<void>;
}

/**
 * Node:s filsystem i Obsidian på datorn, annars null. Laddas först när exporten körs och
 * importeras aldrig, så att pluginet fortfarande startar i Obsidian mobil.
 */
export function nodeFs(): FsPort | null {
  const req = typeof window === 'undefined' ? undefined : (window as unknown as { require?: (m: string) => unknown }).require;
  if (typeof req !== 'function') return null;
  try {
    const fs = (req('fs') as { promises: NodeFsPromises }).promises;
    return { stat: (p) => fs.stat(p), writeFile: (p, d) => fs.writeFile(p, d, 'utf8') };
  } catch {
    return null;
  }
}
