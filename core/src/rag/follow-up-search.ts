import { MEMORY_REVIEW_COMMAND } from '../contracts/chat-records.ts';
import { isSkillOnlyText } from '../contracts/skills.ts';
import { readList, readText } from '../shared/field-readers.ts';
import { WHITESPACE_RUN } from '../shared/text-patterns.ts';
import { splitQuestion } from '../tools/search-scope.ts';

/**
 * "And who told the customer?" names nothing a note search could find. The question it belongs to does, so
 * the search gets that question too. Decided by word rules, without a model, so it costs no time.
 *
 * Measured 2026-12-24 on 80 follow-ups in 20 invented English chats with EmbeddingGemma 2 and ten notes: the
 * newest message alone found the right note for 66, with the message before it for 76, with these rules for 77.
 */

/** What a search looks at from the chat before the newest message. */
export const EARLIER_QUESTIONS = { count: 8, characters: 400 } as const;

/** A message this short rarely says what it is about. */
const MAX_SHORT_WORDS = 4;
/** Chinese and Japanese don't put spaces between words; a word is about two characters long. */
const CHARACTERS_PER_WORD = 2;

const WORD = /[\p{L}\p{N}]+/gu;
const SPACED_WORD = /\S+/gu;
const UNSPACED_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

/** A message that begins with one of these goes on with what was said before. */
const CONTINUING_START =
  /^(?:(?:and|but|so|also|what about|how about|why|since when|а|і|й|та|але|тоді|також|чому|навіщо|відколи|як щодо)(?![\p{L}\p{N}])|那|还|但|为什么|怎么)/iu;

/** Words that point at something named earlier. */
const POINTING_WORDS: ReadonlySet<string> = new Set(
  [
    'it its that this they them their he him his she her there one ones those these other',
    'він вона воно вони його її їх йому їй їм ним нею ними нього неї них',
    'це цей ця ці цього цієї цих цьому цим той те ті того тієї тих тому там туди звідти інший інша інше інші',
  ].flatMap((words) => words.split(' ')),
);
/** "This year" points at the calendar, not at the chat. */
const CALENDAR_PHRASE =
  /(?<![\p{L}\p{N}])(?:(?:this|these|that|those)\s+(?:morning|afternoon|evening|night|weekend|week|month|quarter|summer|autumn|winter|spring|year)s?|(?:цього|цієї|ці)\s+(?:ранку|вечора|тижня|вихідні|вихідних|місяця|кварталу|року|весни|осені|зими))(?![\p{L}\p{N}])/giu;
const POINTING_CHARACTER = /[它他她这那]|呢[？?]?$/u;

/** Thanks and the like ask for no notes at all. */
const ACKNOWLEDGEMENT =
  /^(?:thanks|thank you|thx|ok|okay|great|perfect|cool|nice|got it|дякую|спасибі|добре|ок|чудово|супер|谢谢|好的)[\s.!]*$/iu;

function wordCount(text: string): number {
  const unspaced = text.match(UNSPACED_CHARACTER)?.length ?? 0;
  const spaced = text.replace(UNSPACED_CHARACTER, ' ').match(SPACED_WORD)?.length ?? 0;
  return spaced + unspaced / CHARACTERS_PER_WORD;
}

/** True when a message probably needs the ones before it to be understood. */
export function looksLikeFollowUp(message: string): boolean {
  const text = message.trim();
  return (
    CONTINUING_START.test(text) ||
    POINTING_CHARACTER.test(text) ||
    (text.toLowerCase().replace(CALENDAR_PHRASE, ' ').match(WORD) ?? []).some((word) => POINTING_WORDS.has(word)) ||
    wordCount(text) <= MAX_SHORT_WORDS
  );
}

/** Messages that ask nothing about the notes. */
function asksNothing(message: string): boolean {
  return (
    message === '' || message === MEMORY_REVIEW_COMMAND || isSkillOnlyText(message) || ACKNOWLEDGEMENT.test(message)
  );
}

/** The user's messages before the newest one as a search may use them: the last few, each cut to its beginning. */
export function earlierQuestions(messages: readonly string[]): string[] {
  return messages
    .map((message) => splitQuestion(message).query.replace(WHITESPACE_RUN, ' ').trim())
    .filter((message) => !asksNothing(message))
    .slice(-EARLIER_QUESTIONS.count)
    .map((message) => message.slice(0, EARLIER_QUESTIONS.characters));
}

/** From the last question that stands on its own up to the end. */
function sinceRealQuestion(earlier: readonly string[]): string[] {
  let start = earlier.length - 1;
  while (start > 0 && looksLikeFollowUp(earlier[start] ?? '')) start -= 1;

  return earlier.slice(start);
}

/**
 * The text to search for besides the newest message: the question it belongs to, everything asked since then,
 * and the message itself. Null when the message stands on its own.
 */
export function followUpSearchText(message: string, earlier: readonly string[]): string | null {
  const text = message.trim();
  const questions = earlierQuestions(earlier);
  if (questions.length === 0 || asksNothing(text) || !looksLikeFollowUp(text)) return null;

  return [...sinceRealQuestion(questions), text].join('\n');
}

/** The same from a request or an event, whose fields can hold anything. */
export function readEarlierQuestions(value: unknown): string[] {
  return earlierQuestions(readList(value).flatMap((question) => readText(question) ?? []));
}
