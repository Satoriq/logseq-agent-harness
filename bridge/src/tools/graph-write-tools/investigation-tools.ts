import type { InvestigationScope } from '../../../../core/src/contracts/investigations.ts';
import {
  MAX_INVESTIGATION_QUESTION_CHARACTERS,
  MAX_INVESTIGATION_WORDS_CHARACTERS,
} from '../../../../core/src/contracts/investigations.ts';
import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { OPEN_PROJECT_TOOL } from '../../../../core/src/projects/open-project.ts';
import { LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN } from '../../../../core/src/shared/local-model-context.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { plainOutput } from '../../../../core/src/tools/plain-output.ts';
import { readAnswer } from '../../investigations/investigation-answer.ts';
import { draftOutline, splitWords } from '../../investigations/investigation-page.ts';
import { STEP_NAME, TOOL_GUIDE } from '../../investigations/investigation-prompts.ts';
import type { NoteReader, Step } from '../../investigations/investigation-types.ts';
import { INVESTIGATION_ERROR } from '../../investigations/investigations.ts';
import type { Investigations } from '../../investigations/investigations.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolContext, ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { GraphWriter } from './graph-writer.ts';
import { WRITE_CARD_TITLE } from './graph-write-tools-constants.ts';
import { projectHeading } from './insert-place.ts';
import type { Prepared, WriteToolDeps } from './types.ts';
import { VisibleNotes } from './visible-notes.ts';
import { namesArg, textArg, WRITE_ARG } from './write-args.ts';

export const START_INVESTIGATION_TOOL = 'start_investigation';
const NEXT_NOTES_TOOL = 'next_notes';
const SAVE_FINDINGS_TOOL = 'save_findings';
const MAX_ID_CHARS = 64;
const MAX_SCOPE_CHARS = 20;
/** Fits under the size of one tool result, together with the task and what was found before. */
const TOOL_STEP_CHARACTERS = 16_000;
const RUNNING = 'This investigation is running in the panel. The user can stop it there.';
const FINISHED = 'This investigation is finished. Its answer and findings are on the page of the project.';

/** What the background runner is busy with. A second worker would read the same notes. */
export type IsRunning = (uuid: string) => boolean;
type ToolParts = { dependencies: WriteToolDeps; investigations: Investigations; isRunning: IsRunning };

const idInput = textArg(
  `Id of the investigation, from ${START_INVESTIGATION_TOOL}, or from ${OPEN_PROJECT_TOOL} with the part "${PROJECT_HEADING.investigations}"`,
);

async function callFor(
  { dependencies, isRunning }: ToolParts,
  args: Record<string, unknown>,
  toolContext: ToolContext,
): Promise<{ uuid: string; call: WriteCall; reader: NoteReader }> {
  await dependencies.ensureGraph();
  const uuid = argString(args, 'investigation', { required: true, max: MAX_ID_CHARS }).toLowerCase();
  const { locality, project } = toolContext;
  const limit = project?.isLimit ? await project.members() : undefined;
  const notes = new VisibleNotes(dependencies, locality, limit);
  // Missing, hidden and outside this connection's project all read the same.
  await notes.block(uuid);
  if (isRunning(uuid)) throw new ToolInputError(RUNNING);

  const writer = GraphWriter.forOpenGraph(dependencies);
  const call: WriteCall = { toolArguments: args, toolContext, writer, notes, aiTag: null };
  return { uuid, call, reader: { locality, limit, maxCharacters: TOOL_STEP_CHARACTERS } };
}

function scopeOf(args: Record<string, unknown>): InvestigationScope {
  const scope = argString(args, 'scope', { required: false, max: MAX_SCOPE_CHARS }) ?? 'project';
  if (scope !== 'project' && scope !== 'graph') throw new ToolInputError('"scope" must be project or graph');

  return scope;
}

async function prepareStart(call: WriteCall, investigations: Investigations): Promise<Prepared> {
  const { toolArguments: args, toolContext } = call;
  const question = argString(args, 'question', { required: true, max: MAX_INVESTIGATION_QUESTION_CHARACTERS });
  const words = splitWords(
    argString(args, 'words', { required: false, max: MAX_INVESTIGATION_WORDS_CHARACTERS }) ?? '',
  );
  const scope = scopeOf(args);
  const { locality, project } = toolContext;
  if (scope === 'graph' && project?.isLimit) throw new ToolInputError(INVESTIGATION_ERROR.wholeGraph);

  const place = await projectHeading(call, PROJECT_HEADING.investigations);
  const limit = project?.isLimit ? await project.members() : undefined;
  const selection = { project: place.page.uuid as string, scope, words };
  const { notes, characters } = await investigations.count(selection, { locality, limit });
  if (notes === 0) throw new ToolInputError('No notes were found for this. Try other words, or the scope "graph".');

  const tokens = Math.ceil(characters / LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN).toLocaleString('en-US');
  const draft = { question, scope, words };
  return {
    approval: {
      ...{ tool: START_INVESTIGATION_TOOL, title: WRITE_CARD_TITLE.startInvestigation },
      target: `${place.target}, ${notes} ${plural(notes, 'note')} to read, about ${tokens} tokens`,
      ...{ body: { kind: 'blocks', text: draftOutline(draft) }, warnings: [] },
    },
    targetUuids: place.page.uuid ? [place.page.uuid] : [],
    apply: async () => {
      const { uuid } = await investigations.create(call, draft, false);
      return {
        summary: `started the investigation [id:${uuid}] over ${notes} ${plural(notes, 'note')}. Call ${NEXT_NOTES_TOOL} with this id.`,
        ...{ short: 'started', targetUuids: [uuid], created: [uuid] },
      };
    },
  };
}

function stepOutput(step: Step): string {
  const left = step.kind === 'read' ? `Notes in this batch: ${step.notes}. Left after it: ${step.left}.` : '';
  return [`Batch: ${step.id}`, STEP_NAME[step.kind], left, step.text].filter((part) => part !== '').join('\n');
}

function startTool(approvals: ApprovalFlow, { investigations }: ToolParts): ToolDef {
  return {
    ...{ name: START_INVESTIGATION_TOOL, kind: 'write', chatOnly: true, apps: true },
    description:
      'Start an investigation: one question over many notes, read in batches, with checked quotes and progress that is ' +
      `kept. Use it when the notes for a question are too many to read at once. Then work with ${NEXT_NOTES_TOOL} and ` +
      `${SAVE_FINDINGS_TOOL}.`,
    inputSchema: objectInput(
      {
        question: textArg('The question, clear on its own'),
        scope: {
          type: 'string',
          enum: ['project', 'graph'],
          description: 'The notes of the project (default) or of the whole graph',
        },
        words: textArg('Only notes with one of these words or phrases, separated by commas'),
        project: WRITE_ARG.project,
      },
      ['question'],
    ),
    label: () => 'proposing an investigation',
    run: approvals.runner(START_INVESTIGATION_TOOL, (call) => prepareStart(call, investigations)),
  };
}

function nextNotesTool(parts: ToolParts): ToolDef {
  return {
    ...{ name: NEXT_NOTES_TOOL, kind: 'read', chatOnly: true, apps: true },
    description:
      'Read the next batch of an investigation, with what was found so far, also of one that another model started. ' +
      `Answer each batch with ${SAVE_FINDINGS_TOOL}.`,
    inputSchema: objectInput({ investigation: idInput }, ['investigation']),
    label: () => 'reading the next notes',
    run: async (args, toolContext) => {
      const { uuid, call, reader } = await callFor(parts, args, toolContext);
      const step = await parts.investigations.nextStep(uuid, call, reader);
      if (!step) return plainOutput(FINISHED);

      return { text: stepOutput(step), sentUuids: step.sentUuids, hiddenCount: 0 };
    },
  };
}

function saveFindingsTool(parts: ToolParts): ToolDef {
  return {
    ...{ name: SAVE_FINDINGS_TOOL, kind: 'write', chatOnly: true, apps: true },
    description:
      'Save what a batch of an investigation gave, also when it gave nothing. It needs no approval, because the user ' +
      `approved the investigation. ${TOOL_GUIDE}`,
    inputSchema: objectInput(
      {
        investigation: idInput,
        batch: textArg(`The batch id from ${NEXT_NOTES_TOOL}`),
        findings: {
          type: 'array',
          description: 'What this batch shows',
          items: objectInput(
            {
              line: { type: 'integer', minimum: 1, description: 'Number of the line' },
              quote: textArg('Exact words of that line'),
              text: textArg('What the quote shows'),
              hypothesis: { type: 'integer', minimum: 1, description: 'Its number' },
              supports: { type: 'boolean', description: 'For it or against it' },
            },
            ['line', 'quote', 'text'],
          ),
        },
        hypotheses: namesArg('New ones, in a "read" step'),
        answer: namesArg('One paragraph per item, in the "answer" step'),
        next_steps: namesArg('In the "answer" step'),
      },
      ['investigation', 'batch'],
    ),
    label: () => 'saving what was found',
    run: async (args, toolContext) => {
      const { uuid, call } = await callFor(parts, args, toolContext);
      const batch = argString(args, 'batch', { required: true, max: MAX_ID_CHARS });
      if (parts.investigations.openStep(batch)?.uuid !== uuid) throw new ToolInputError(INVESTIGATION_ERROR.oldStep);

      const { findings, refused } = await parts.investigations.save(batch, readAnswer(args), call);
      const left = refused === 0 ? '' : ` ${refused} left out: the quote is not in that line, or it was known.`;
      return plainOutput(`Saved ${findings} ${plural(findings, 'finding')}.${left} Call ${NEXT_NOTES_TOOL} to go on.`);
    },
  };
}

export function investigationTools(approvals: ApprovalFlow, parts: ToolParts): ToolDef[] {
  return [startTool(approvals, parts), nextNotesTool(parts), saveFindingsTool(parts)];
}
