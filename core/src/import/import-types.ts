import type { Day } from '../projects/project-records.ts';

export type ImportKind = 'meeting' | 'document';

/** One block of an imported file. Code keeps its line breaks and marks, everything else is one line of words. */
export type ImportBlock = { text: string; code?: { language: string }; children: ImportBlock[] };

export type ImportFile = {
  /** With its extension, which decides how the text is read. */
  name: string;
  text: string;
  kind: ImportKind;
  title?: string | undefined;
  date?: Day | undefined;
  people?: readonly string[] | undefined;
};

/** A file as it goes into the notes: one block with these under it. Nothing in it is a link, tag or property. */
export type ImportedItem = {
  kind: ImportKind;
  title: string;
  /** "Date: …" and "People: …". */
  facts: string[];
  sections: ImportBlock[];
};

/** A file that can't be read. The message is for the user. */
export class ImportError extends Error {}

export const MAX_IMPORT_CHARACTERS = 2_000_000;
export const MAX_IMPORT_TITLE_CHARACTERS = 150;
/** The first word of the lines under an imported block. `record_in_project` reads the date for "Recorded". */
export const IMPORT_FACT = { date: 'Date', people: 'People' } as const;
