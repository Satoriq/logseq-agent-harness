import type { ChecklistItem } from '../../../../../core/src/contracts/chat-records.ts';
import { MAX_CHECKLIST_ITEM_CHARS, MAX_CHECKLIST_ITEMS } from './continue-constants.ts';

const CHECKLIST_LINE = /^\s*(?:[-*]|\d+[.)])\s*\[(?<mark>[ xX])\]\s*(?<text>\S.*)$/u;

/** Splits a check's answer into its checklist and everything else it said. */
export function readChecklist(lines: readonly string[]): { checklist: ChecklistItem[]; rest: string[] } {
  const checklist: ChecklistItem[] = [];
  const rest: string[] = [];

  for (const line of lines) {
    const { mark, text } = CHECKLIST_LINE.exec(line)?.groups ?? {};
    if (text === undefined) rest.push(line);
    else checklist.push({ text: text.trim().slice(0, MAX_CHECKLIST_ITEM_CHARS), isDone: mark !== ' ' });
  }

  return { checklist: checklist.slice(0, MAX_CHECKLIST_ITEMS), rest };
}

export function doneCount(checklist: readonly ChecklistItem[]): number {
  return checklist.filter((item) => item.isDone).length;
}

/** What the next attempt is told: the open results, and what the check said about them. */
export function describeOpenWork(checklist: readonly ChecklistItem[], summary: string): string {
  const open = checklist.filter((item) => !item.isDone).map((item) => `- ${item.text}`);
  return [summary, ...open].filter(Boolean).join('\n');
}
