import { PIN_LIMIT } from '../contracts/pinned-answers.ts';
import { truncate } from '../shared/text-format.ts';
import { LINE_BREAK, WHITESPACE_RUN } from '../shared/text-patterns.ts';

/** Splits an answer into sentences and gives each one the notes it cites. */

export type AnswerSentence = { text: string; sources: string[] };

const FENCE = /^\s*(?:```|~~~)/u;
const HEADING = /^\s*#{1,6}\s/u;
const TABLE_RULE = /^[\s|:-]+$/u;
const LIST_MARK = /^\s*(?:>\s*)*(?:[-*+]|\d{1,3}[.)])?\s+/u;
const EMPHASIS = /\*\*|__|`/gu;
const CITATION = /\(\(([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\)\)|\[N(\d{1,3})\]/giu;
const CITATION_AFTER_STOP = /([.!?…]+)((?:\s*(?:\(\([\da-f-]{36}\)\)|\[N\d{1,3}\]))+)/giu;
const SPACE_BEFORE_MARK = /\s+(?=[.,;:!?…])/gu;
const ONE_WORD = /^\S+$/u;
const HAS_WORDS = /[\p{L}\p{N}]/u;

/** Lines that say something: no code, diagrams, headings or rules of a table. */
function proseLines(answer: string): string[] {
  let isInFence = false;
  return answer.split(LINE_BREAK).filter((line) => {
    if (FENCE.test(line)) {
      isInFence = !isInFence;
      return false;
    }

    return !isInFence && !HEADING.test(line) && !TABLE_RULE.test(line);
  });
}

function wordsOf(segment: string): string {
  return segment
    .replace(CITATION, '')
    .replace(EMPHASIS, '')
    .replace(WHITESPACE_RUN, ' ')
    .replace(SPACE_BEFORE_MARK, '')
    .trim();
}

function citedIn(segment: string, attached: readonly string[]): string[] {
  return [...segment.matchAll(CITATION)].flatMap(([, uuid, number]) => {
    const source = uuid ?? attached[Number(number) - 1];
    return source === undefined ? [] : [source.toLowerCase()];
  });
}

function joinSentences(first: AnswerSentence, second: AnswerSentence): AnswerSentence {
  return { text: `${first.text} ${second.text}`.trim(), sources: [...first.sources, ...second.sources] };
}

function sentencesIn(line: string, attached: readonly string[], segmenter: Intl.Segmenter): AnswerSentence[] {
  const sentences: AnswerSentence[] = [];
  // A citation often follows the full stop of its sentence, where it would count for the next one.
  const joined = line.replace(CITATION_AFTER_STOP, '$2$1');

  for (const { segment } of segmenter.segment(joined)) {
    const text = wordsOf(segment);
    const sources = citedIn(segment, attached);
    const previous = sentences.at(-1);

    // "Dr." and "Yes." say nothing alone.
    if (previous && ONE_WORD.test(previous.text)) Object.assign(previous, joinSentences(previous, { text, sources }));
    else if (HAS_WORDS.test(text)) sentences.push({ text, sources });
    else previous?.sources.push(...sources);
  }

  return sentences;
}

/** `attached`: the notes that went with the question, which the answer cites as [N1], [N2] and so on. */
export function answerSentences(answer: string, attached: readonly string[] = []): AnswerSentence[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  return proseLines(answer)
    .map((line) => line.replace(LIST_MARK, ''))
    .flatMap((line) => sentencesIn(line, attached, segmenter))
    .slice(0, PIN_LIMIT.sentences)
    .map(({ text, sources }) => ({
      text: truncate(text, PIN_LIMIT.sentenceChars),
      sources: [...new Set(sources)],
    }));
}
