import { describe, it, expect } from 'vitest';
import { nodeFs, writeSwinxFile, type FsPort } from '../src/swinxFile';

function fakeFs(kind: 'dir' | 'file' | 'missing') {
  const written: { path: string; data: string }[] = [];
  const fs: FsPort = {
    stat: async () => {
      if (kind === 'missing') throw new Error('ENOENT');
      return { isDirectory: () => kind === 'dir' };
    },
    writeFile: async (path, data) => {
      written.push({ path, data });
    },
  };
  return { fs, written };
}

describe('writeSwinxFile', () => {
  it('skriver filen i mappen och returnerar sökvägen', async () => {
    const { fs, written } = fakeFs('dir');
    const path = await writeSwinxFile(fs, 'C:\\Git\\tools\\swinx-fill\\', '2026-v47-weeks.json', '[]\n');
    expect(path).toBe('C:\\Git\\tools\\swinx-fill\\2026-v47-weeks.json');
    expect(written).toEqual([{ path, data: '[]\n' }]);
  });

  it('mapp som saknas ger ett fel och inget skrivs', async () => {
    const { fs, written } = fakeFs('missing');
    await expect(writeSwinxFile(fs, 'C:\\saknas', 'x.json', '[]')).rejects.toThrow('Mappen C:\\saknas finns inte');
    expect(written).toEqual([]);
  });

  it('mapp som är en fil ger samma fel', async () => {
    const { fs, written } = fakeFs('file');
    await expect(writeSwinxFile(fs, 'C:\\saknas', 'x.json', '[]')).rejects.toThrow('Mappen C:\\saknas finns inte');
    expect(written).toEqual([]);
  });

  it('nodeFs är null utan Obsidian på datorn', () => {
    expect(nodeFs()).toBeNull();
  });
});
