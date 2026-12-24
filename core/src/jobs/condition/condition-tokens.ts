import { CONDITION_PROBLEM } from './condition-constants.ts';
import { ConditionError } from './condition-error.ts';

export type Token = { kind: 'name' | 'sign' | 'end'; text: string; line: number } | LiteralToken;
type LiteralToken = { kind: 'number' | 'text'; text: string; line: number; value: number | string };

const SKIPPED = /(?:\s|\/\/[^\n]*)+/uy;
const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
const NUMBER = /\d+(?:\.\d+)?/uy;
const TEXT = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/uy;
const SIGN = /===|!==|=>|==|!=|<=|>=|&&|\|\||\?\?|\?\.|[-+*/%<>!?:.,;()[\]=]/uy;
const QUOTE = /["']/u;
const ESCAPE = /\\(.)/gu;
const ESCAPED: Readonly<Record<string, string>> = { n: '\n', t: '\t' };

export function fail(problem: string, line: number): never {
  throw new ConditionError(CONDITION_PROBLEM.at(problem, line));
}

function matchAt(source: string, position: number, pattern: RegExp): string {
  const sticky = pattern;
  sticky.lastIndex = position;
  return sticky.exec(source)?.[0] ?? '';
}

function tokenAt(source: string, position: number, line: number): Token {
  const text = matchAt(source, position, TEXT);

  if (text !== '') {
    const value = text.slice(1, -1).replaceAll(ESCAPE, (_all, character: string) => ESCAPED[character] ?? character);
    return { kind: 'text', text, line, value };
  }

  const number = matchAt(source, position, NUMBER);
  if (number !== '') return { kind: 'number', text: number, line, value: Number(number) };

  const name = matchAt(source, position, NAME);
  if (name !== '') return { kind: 'name', text: name, line };

  const sign = matchAt(source, position, SIGN);
  if (sign !== '') return { kind: 'sign', text: sign, line };

  const character = source[position] ?? '';
  return fail(QUOTE.test(character) ? CONDITION_PROBLEM.openText : CONDITION_PROBLEM.character(character), line);
}

export function endToken(line: number): Token {
  const nothing = '';
  return { kind: 'end', text: nothing, line };
}

export function tokensOf(source: string): Token[] {
  const tokens: Token[] = [];
  let position = 0;
  let line = 1;

  for (;;) {
    const skipped = matchAt(source, position, SKIPPED);
    line += skipped.split('\n').length - 1;
    position += skipped.length;
    if (position >= source.length) return [...tokens, endToken(line)];

    const token = tokenAt(source, position, line);
    tokens.push(token);
    position += token.text.length;
  }
}
