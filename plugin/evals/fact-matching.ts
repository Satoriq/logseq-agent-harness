/** Finds facts in the text of an answer: words with any ending, whole numbers, and dates in all their forms. */

const ANSWER_LINE = /^\W*answer\W*:\W*(.*)$/gimu;
const MARKUP = /[*_`[\]]/gu;
const WHITESPACE = /\s+/gu;
const DIGIT_GROUP = /(?<=\d)[,. \u00A0\u202F](?=\d{3}(?!\d))/gu;
/** "couldn't" and "cannot" say the same as "could not" and "can not". */
const CONTRACTED_NOT = /n['’]t(?!\p{L})/giu;
const CANNOT = /\bcannot\b/giu;
const REGEX_SYNTAX = /[$()*+.?[\\\]^{|}]/gu;
const ENDS_WITH_DIGIT = /\d$/u;
/** `2026-05-18`, or `03-03` when the year does not matter. */
const DATE_FACT = /^(?:\d{4}-)?(\d\d)-(\d\d)$/u;

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const SHORT_MONTH_CHARS = 3;

/** Small letters, no markup, "not" as a word of its own, and numbers without the marks between their thousands. */
export function plain(text: string): string {
  return text
    .replace(MARKUP, '')
    .replace(DIGIT_GROUP, '')
    .replace(CONTRACTED_NOT, ' not')
    .replace(CANNOT, 'can not')
    .replace(WHITESPACE, ' ')
    .trim()
    .toLowerCase();
}

/** The ways a date is written in an answer. */
function waysToSay(fact: string): string[] {
  const [, month = '', day = ''] = DATE_FACT.exec(fact) ?? [];
  const name = MONTHS[Number(month) - 1];
  if (name === undefined) return [plain(fact)];

  const names = [name, name.slice(0, SHORT_MONTH_CHARS)];
  const number = String(Number(day));
  const days = [number, day].flatMap((text) => [text, `${text}st`, `${text}nd`, `${text}rd`, `${text}th`]);
  return [
    `${month}-${day}`,
    ...names.flatMap((shown) =>
      days.flatMap((text) => [`${text} ${shown}`, `${text} of ${shown}`, `${shown} ${text}`]),
    ),
  ];
}

/** A whole number, or a word with any ending: "walnut" is also in "walnuts", but "7" is not in "17" or "70". */
export function says(text: string, fact: string): boolean {
  return waysToSay(fact).some((words) => {
    const end = ENDS_WITH_DIGIT.test(words) ? String.raw`(?!\d)` : '';
    const literal = words.replace(REGEX_SYNTAX, String.raw`\$&`);
    return new RegExp(String.raw`(?<![\p{L}\d])${literal}${end}`, 'u').test(text);
  });
}

/** The last "Answer:" line. Without one, the whole reply counts as the answer. */
export function answerOf(reply: string): string {
  return ([...reply.matchAll(ANSWER_LINE)].at(-1)?.[1] ?? reply).trim();
}
