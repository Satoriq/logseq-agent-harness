import type { FileAttachment, PdfAttachment } from '../../../../core/src/contracts/chat-records.ts';
import { importOutline } from '../../../../core/src/import/import-outline.ts';
import {
  ImportError,
  MAX_IMPORT_CHARACTERS,
  MAX_IMPORT_TITLE_CHARACTERS,
} from '../../../../core/src/import/import-types.ts';
import type { ImportedItem, ImportFile, ImportKind } from '../../../../core/src/import/import-types.ts';
import { readImport } from '../../../../core/src/import/read-import.ts';
import { readDay } from '../../../../core/src/projects/project-records.ts';
import { isStringArray } from '../../../../core/src/shared/guards.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { PdfTexts } from '../../pdf/pdf-texts.ts';
import { argInt, argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { targetWithAccess } from './graph-tags.ts';
import { WRITE_CARD_TITLE } from './graph-write-tools-constants.ts';
import { applyImport, planImport, planSummary } from './import-item.ts';
import type { ImportPlan } from './import-item.ts';
import type { ImportLedger } from './import-ledger.ts';
import type { Prepared } from './types.ts';

const IMPORT_TOOL = 'import_to_project';
const MAX_KIND_CHARS = 20;
const MAX_DAY_CHARS = 40;
const MAX_FILE_NUMBER = 100;
const MAX_NAMED_PEOPLE = 50;
/** Enough of the text on the card to know what it is. */
const MAX_SAMPLE_LINES = 12;
const DEFAULT_NAME = 'Imported text';
const PDF_TIMEOUT_MS = 30_000;

const INPUT_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    kind: { type: 'string', enum: ['meeting', 'document'] },
    title: { type: 'string', description: 'Needed with "text"' },
    text: { type: 'string', description: 'The whole transcript, or the document as Markdown, word for word' },
    file: {
      type: 'integer',
      minimum: 1,
      description: 'Instead of "text": a file attached to this chat, 1 is the newest',
    },
    date: { type: 'string', description: 'YYYY-MM-DD, the day of the meeting or document, if known' },
    people: { type: 'array', items: { type: 'string' }, description: 'Who took part, if known' },
    project: { type: 'string', description: 'Name of the project, if this chat or connection has none' },
  },
  ['kind'],
);

const pdfTexts = new PdfTexts();

/** The text of a PDF, or of a text file as it is. */
export async function attachedText(file: FileAttachment | PdfAttachment): Promise<string> {
  return file.type === 'pdf' ? (await pdfTexts.read(file.data, AbortSignal.timeout(PDF_TIMEOUT_MS))).text : file.text;
}

async function attachedFile({
  writer,
  toolArguments,
  toolContext,
}: WriteCall): Promise<Pick<ImportFile, 'name' | 'text'>> {
  const { chatFiles } = writer.dependencies;
  const number = argInt(toolArguments, 'file', { min: 1, max: MAX_FILE_NUMBER, fallback: 1 });
  // An app has no files here: its requests share one chat that holds none.
  const files = toolContext.chatId === undefined ? [] : ((await chatFiles?.(toolContext.chatId)) ?? []);
  const file = files.at(-number);
  if (!file) throw new ToolInputError('There is no such file in this chat. Give the words in "text".');

  return { name: file.name, text: await attachedText(file) };
}

function kindOf(args: WriteCall['toolArguments']): ImportKind {
  const kind = argString(args, 'kind', { required: true, max: MAX_KIND_CHARS });
  if (kind !== 'meeting' && kind !== 'document') throw new ToolInputError('"kind" must be meeting or document');

  return kind;
}

function peopleOf({ people }: WriteCall['toolArguments']): string[] | undefined {
  if (people === undefined) return undefined;

  if (!isStringArray(people) || people.length > MAX_NAMED_PEOPLE) {
    throw new ToolInputError(`"people" must be a list of at most ${MAX_NAMED_PEOPLE} names`);
  }

  return people;
}

async function requestedItem(call: WriteCall): Promise<ImportedItem> {
  const { toolArguments } = call;
  const title = argString(toolArguments, 'title', { required: false, max: MAX_IMPORT_TITLE_CHARACTERS });
  const text = argString(toolArguments, 'text', { required: false, max: MAX_IMPORT_CHARACTERS });
  const day = argString(toolArguments, 'date', { required: false, max: MAX_DAY_CHARS });
  const date = day === undefined ? undefined : readDay(day);
  if (date === null) throw new ToolInputError('"date" must be a day, such as 2026-04-01');
  if (text !== undefined && title === undefined) throw new ToolInputError('"title" is needed with "text"');

  const file = text === undefined ? await attachedFile(call) : { name: DEFAULT_NAME, text };

  try {
    return readImport({ ...file, kind: kindOf(toolArguments), title, date, people: peopleOf(toolArguments) });
  } catch (error) {
    if (error instanceof ImportError) throw new ToolInputError(error.message);

    throw error;
  }
}

/** The start of the text, and how much more there is. */
export function importSample({ item, stored, changes }: ImportPlan): string {
  const added = importOutline(changes.additions.flatMap(({ sections }) => sections)).split('\n');
  const more = added.length - MAX_SAMPLE_LINES;
  return [
    `- ${item.title}`,
    ...(stored ? [] : item.facts.map((fact) => `  - ${fact}`)),
    ...added.slice(0, MAX_SAMPLE_LINES).map((line) => `  ${line}`),
    ...(more > 0 ? [`  - … and ${more} more ${plural(more, 'line')}`] : []),
  ].join('\n');
}

function cardTitle({ item, stored }: ImportPlan): string {
  if (stored) return WRITE_CARD_TITLE.updateImport;

  return item.kind === 'meeting' ? WRITE_CARD_TITLE.importMeeting : WRITE_CARD_TITLE.importDocument;
}

async function prepareImport(call: WriteCall, ledger: ImportLedger): Promise<Prepared> {
  const plan = await planImport(call, await requestedItem(call), ledger);
  const { added, removed, isSame } = planSummary(plan);

  if (isSame) {
    throw new ToolInputError(
      `"${plan.item.title}" is in this project already and has the same text. Nothing was changed.`,
    );
  }

  const removal = `Removes ${removed} ${plural(removed, 'block')} of the earlier import that ${removed === 1 ? 'is' : 'are'} not in the text any more.`;
  return {
    approval: {
      tool: IMPORT_TOOL,
      title: cardTitle(plan),
      target: targetWithAccess(call, `page "${plan.pageTitle}", ${added} ${plural(added, 'block')}`),
      body: { kind: 'blocks', text: importSample(plan) },
      warnings: removed > 0 ? [removal] : [],
    },
    targetUuids: plan.stored ? [plan.stored.uuid] : [],
    apply: (options) => applyImport(call, plan, { ledger, options, isByUser: false }),
  };
}

export function importTool(approvals: ApprovalFlow, ledger: ImportLedger): ToolDef {
  return {
    name: IMPORT_TOOL,
    kind: 'write',
    description:
      'Propose adding a meeting transcript or a document to the project, as one block with the text under it. ' +
      'Give the original words, not a summary. Importing the same title again changes only what is different. ' +
      'The user must approve it.',
    inputSchema: INPUT_SCHEMA,
    label: () => 'proposing an import',
    run: approvals.runner(IMPORT_TOOL, (call) => prepareImport(call, ledger)),
  };
}
