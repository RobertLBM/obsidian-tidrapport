import type { Post } from '../src/model';

export const P = (projekt: string, aktivitet: string, tid: number | null, kommentar = ''): Post =>
  ({ projekt, aktivitet, tid, kommentar });

export const DAG_17 = [
  '1547-100', '',
  '| Projekt  | Aktivitet  | Tid | Kommentar |',
  '| -------- | ---------- | --- | --------- |',
  '| 1547-100 | PROJEKTL_D | 2   |           |',
  '| 1547-100 | UTV_L      |     |           |',
  '| 1321     | UTVBUG_I   | 2   |           |',
  '|          |            |     |           |',
  ''].join('\n');
