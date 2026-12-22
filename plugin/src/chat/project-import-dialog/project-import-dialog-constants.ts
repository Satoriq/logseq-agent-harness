import type { ImportKind } from '../../../../core/src/import/import-types.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';

export const IMPORT_CLASS = {
  hint: 'lsai-hint',
  files: 'lsai-import-files',
  file: 'lsai-import-file',
  name: 'lsai-import-name',
  sample: 'lsai-import-sample',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
} as const;

export const IMPORT_KEY = 'project-import';

export const IMPORT_TEXT = {
  title: (name: string) => `Import into “${name}”`,
  close: 'Close',
  about:
    'Transcripts (.vtt, .srt, .txt, .md) and documents (.md, .pdf). From Notion: export as Markdown, unzip it, and choose the .md files. The files stay as they are.',
  inert: 'Links, tags and @ai inside the text become plain words.',
  kind: 'What are they',
  kindHint: 'Each file becomes one block on a page of its own kind.',
  choose: 'Choose files…',
  chooseTitle: 'Shows what would be added. Nothing is written yet.',
  reading: (done: number, total: number) => `Reading ${done + 1} of ${total}…`,
  importing: (done: number, total: number) => `Importing ${done + 1} of ${total}…`,
  confirm: (count: number) => `Import ${count} ${plural(count, 'file')}`,
  confirmTitle: 'Writes them into your graph',
  tooMany: (limit: number) => `Choose at most ${limit} files at a time.`,
  failed: 'The Bridge did not answer.',
  ask: 'Ask for decisions',
  askTitle: 'Puts a question about this meeting into the text box. Nothing is sent before you press Enter.',
  /** Only the id: the model reads the meeting itself, under its own privacy rules. */
  question: (uuid: string) =>
    `Read the meeting [id:${uuid}] and propose its decisions, open questions and tasks for this project. Give the line each one comes from as its source.`,
} as const;

export const IMPORT_KIND: Readonly<Record<ImportKind, string>> = { meeting: 'Meetings', document: 'Documents' };

export const IMPORT_STATE = {
  new: (page: string, added: number) => `New on “${page}”, ${added} ${plural(added, 'block')}`,
  changed: (page: string, added: number, removed: number) =>
    `On “${page}” already. Adds ${added} ${plural(added, 'block')}, removes ${removed} that ${removed === 1 ? 'is' : 'are'} gone from the file.`,
  same: 'Is in the project already, with the same text',
  done: (page: string) => `Imported to “${page}”`,
} as const;
