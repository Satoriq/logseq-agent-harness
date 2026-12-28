import type { ChecklistItem } from '../../../../../core/src/contracts/chat-records.ts';
import type { ConsultRequest } from '../../../providers/provider-types.ts';
import type { AttemptResult } from './types.ts';
import type { RunningTurn } from '../types.ts';
import { readChecklist } from './checklist.ts';
import {
  CHECK_PROMPT,
  CHECK_TIMEOUT_MS,
  CUSTOM_CHECK_INTRO,
  MAX_CHECK_CHARS,
  MAX_SUMMARY_CHARS,
} from './continue-constants.ts';
import type { RecordedWork } from './recorded-work.ts';

const LINE_BREAK = /\r?\n/u;
/** The verdict comes first, whatever Markdown or label a model puts around it. "Not DONE" is no verdict. */
const VERDICT =
  /^[^\p{L}\p{N}]*(?:(?:[Ff]inal )?(?:[Vv]erdict|[Ss]tatus)[^\p{L}\p{N}]+)?(DONE|MORE|STALLED|BLOCKED)\b[\t *_:.;,—–-]*/u;

export type VerdictStatus = 'DONE' | 'MORE' | 'STALLED' | 'BLOCKED';
export type Verdict = { status: VerdictStatus; summary: string; checklist: ChecklistItem[] };

export type Evidence = { result: AttemptResult; recorded: RecordedWork; checklist: ChecklistItem[] | undefined };

/** Undefined when the answer has no verdict at its start. */
export function parseVerdict(answer: string): Verdict | undefined {
  const match = VERDICT.exec(answer);
  if (!match) return undefined;

  const { checklist, rest } = readChecklist(answer.slice(match[0].length).split(LINE_BREAK));
  const said = match[1] as VerdictStatus;
  // The list decides: work with an open result is not finished, whatever the first line says.
  const hasOpenItems = checklist.some((item) => !item.isDone);
  return {
    status: said === 'DONE' && hasOpenItems ? 'MORE' : said,
    summary: rest.join(' ').trim().slice(0, MAX_SUMMARY_CHARS),
    checklist,
  };
}

type CheckedText = { request: string; progress: string | undefined; reply: string };

/** Only what the provider that wrote the answer already had. */
function checkedText({ result: { task = '', text, progress } }: Evidence): CheckedText {
  return { request: task.slice(0, MAX_CHECK_CHARS), progress, reply: text.slice(-MAX_CHECK_CHARS) };
}

/** Everything in a check that can quote a note or the chat, for the banned-words review. */
export function reviewableText(evidence: Evidence): string {
  const { request, progress, reply } = checkedText(evidence);
  const listed = evidence.checklist?.map((item) => item.text) ?? [];
  return [request, progress, reply, ...listed].filter(Boolean).join('\n\n');
}

/** The question for the model that checks: the one that wrote the answer, or the other one the user chose. */
export function checkRequest(checker: RunningTurn, evidence: Evidence): ConsultRequest {
  const { continuePrompt, modelId, effort, active } = checker;
  const { recorded, checklist } = evidence;
  return {
    systemPrompt: continuePrompt ? [CUSTOM_CHECK_INTRO, continuePrompt, CHECK_PROMPT].join('\n\n') : CHECK_PROMPT,
    model: modelId,
    effort,
    question: JSON.stringify({ ...checkedText(evidence), recorded, checklist }),
    signal: AbortSignal.any([active.controller.signal, AbortSignal.timeout(CHECK_TIMEOUT_MS)]),
  };
}
