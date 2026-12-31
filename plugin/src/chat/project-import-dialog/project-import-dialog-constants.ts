import type { ImportKind } from '../../../../core/src/import/import-types.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';

export const IMPORT_CLASS = {
  hint: 'lsai-hint',
  form: 'lsai-meeting-form',
  files: 'lsai-import-files',
  file: 'lsai-import-file',
  head: 'lsai-import-head',
  name: 'lsai-import-name',
  remove: 'lsai-icon lsai-import-remove',
  sample: 'lsai-import-sample',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
} as const;

export const IMPORT_KEY = 'project-import';

export const IMPORT_TEXT = {
  title: (name: string) => `Import into “${name}”`,
  close: 'Close',
  about:
    'Transcripts (.vtt, .srt, .txt, .md) and documents (.md, .pdf). From Notion: export as Markdown, unzip it, and choose the .md files. You can choose several at once with ⌘ (Ctrl) or Shift, and add more after that. The files stay as they are.',
  inert: 'Links, tags and @ai inside the text become plain words.',
  kind: 'What are they',
  kindHint: 'Each file becomes one block on a page of its own kind.',
  choose: 'Choose files…',
  chooseMore: 'Add more files…',
  remove: (name: string) => `Take “${name}” off this list`,
  chooseTitle: 'Shows what would be added. Nothing is written yet.',
  reading: (done: number, total: number) => `Reading ${done + 1} of ${total}…`,
  importing: (done: number, total: number) => `Importing ${done + 1} of ${total}…`,
  confirm: (count: number) => `Import ${count} ${plural(count, 'file')}`,
  confirmTitle: 'Writes them into your graph',
  tooMany: (limit: number) => `Import at most ${limit} files at a time.`,
  failed: 'The Orchestrator did not answer.',
} as const;

export const MEETING_TEXT = {
  label: 'Meeting prompt',
  prompt: `Write concise notes for this project in this order:
Decisions — what was agreed and why.
Open questions — unresolved issues and who can answer them.
Tasks — action, owner and due date when stated.
Summary for agents — meeting date, context, constraints and next steps for future work. Use the meeting date from the text or today if unknown. Logseq will link the date to the journal.
Cite a short source quote or timestamp for each item. Separate proposals from decisions. If nothing was recorded, say so. Never invent details.`,
  choose: 'Choose a model',
  journal: 'Open journal day',
  generate: 'Generate',
  hint: 'Adds notes above the transcript. The original text stays in place.',
  save: 'Save to chat',
  saveHint: 'Also keep the prompt and notes in a new project chat.',
  running: 'Generating notes… You can close this window and keep working.',
  done: (title: string) => `Meeting notes ready for “${title}”.`,
  failed: (title: string) => `Could not generate notes for “${title}”.`,
} as const;

export const IMPORT_KIND: Readonly<Record<ImportKind, string>> = { meeting: 'Meetings', document: 'Documents' };

export const IMPORT_STATE = {
  new: (page: string, added: number) => `New on “${page}”, ${added} ${plural(added, 'block')}`,
  changed: (page: string, added: number, removed: number) =>
    `On “${page}” already. Adds ${added} ${plural(added, 'block')}, removes ${removed} that ${removed === 1 ? 'is' : 'are'} gone from the file.`,
  same: 'Is in the project already, with the same text',
  done: (page: string) => `Imported to “${page}”`,
} as const;
