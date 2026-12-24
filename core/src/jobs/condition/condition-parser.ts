import { CONDITION_PROBLEM, MAX_CONDITION_CHARS, MAX_CONDITION_DEPTH } from './condition-constants.ts';
import { ConditionError } from './condition-error.ts';
import { endToken, fail, tokensOf } from './condition-tokens.ts';
import type { Token } from './condition-tokens.ts';

/** Reads the part of JavaScript that a condition may use: one expression, with `const` lines before it. */

export type Expression = { line: number } & (
  | { kind: 'literal'; value: unknown }
  | { kind: 'list'; items: Expression[] }
  | { kind: 'name'; name: string }
  | { kind: 'member'; object: Expression; key: Expression }
  | { kind: 'call'; callee: Expression; inputs: Expression[] }
  | { kind: 'arrow'; names: string[]; body: Expression }
  | { kind: 'unary'; sign: string; operand: Expression }
  | { kind: 'binary'; sign: string; left: Expression; right: Expression }
  | { kind: 'choice'; test: Expression; yes: Expression; no: Expression }
);
export type Condition = { constants: { name: string; value: Expression }[]; result: Expression };

/** From the loosest to the tightest. */
const LEVELS: readonly (readonly string[])[] = [
  ['||', '??'],
  ['&&'],
  ['===', '!==', '==', '!='],
  ['<', '<=', '>', '>='],
  ['+', '-'],
  ['*', '/', '%'],
];
const KEYWORD_VALUES: ReadonlyMap<string, unknown> = new Map<string, unknown>([
  ['true', true],
  ['false', false],
  ['null', null],
  ['undefined', undefined],
]);
const RESERVED = new Set(['const', 'return', 'let', 'var', 'function', 'new', 'this', 'await', 'async', 'typeof']);

class Parser {
  readonly #tokens: readonly Token[];
  #position = 0;
  #depth = 0;

  constructor(source: string) {
    this.#tokens = tokensOf(source);
  }

  condition(): Condition {
    const constants: Condition['constants'] = [];

    while (this.#takeWord('const')) {
      const name = this.#name();
      this.#expect('=');
      constants.push({ name, value: this.#expression() });
      this.#expect(';');
    }

    this.#takeWord('return');
    const result = this.#expression();
    this.#take(';');
    return this.#token.kind === 'end' ? { constants, result } : this.#unexpected();
  }

  // ---------- tokens ----------

  get #token(): Token {
    return this.#peek(0);
  }

  #peek(ahead: number): Token {
    const last = this.#tokens.at(-1) ?? endToken(1);
    return this.#tokens[this.#position + ahead] ?? last;
  }

  #isSign(text: string, ahead = 0): boolean {
    const token = this.#peek(ahead);
    return token.kind === 'sign' && token.text === text;
  }

  #take(sign: string): boolean {
    const isThere = this.#isSign(sign);
    if (isThere) this.#position += 1;

    return isThere;
  }

  #takeWord(word: string): boolean {
    const isThere = this.#token.kind === 'name' && this.#token.text === word;
    if (isThere) this.#position += 1;

    return isThere;
  }

  #expect(sign: string): void {
    if (!this.#take(sign)) this.#unexpected();
  }

  #name(): string {
    const { kind, text } = this.#token;
    if (kind !== 'name' || RESERVED.has(text) || KEYWORD_VALUES.has(text)) return this.#unexpected();

    this.#position += 1;
    return text;
  }

  #unexpected(): never {
    const { kind, text, line } = this.#token;
    return fail(kind === 'end' ? CONDITION_PROBLEM.end : CONDITION_PROBLEM.unexpected(text), line);
  }

  // ---------- expressions ----------

  #expression(): Expression {
    this.#depth += 1;
    if (this.#depth > MAX_CONDITION_DEPTH) return fail(CONDITION_PROBLEM.tooDeep, this.#token.line);

    const expression = this.#isArrow() ? this.#arrow() : this.#choice();
    this.#depth -= 1;
    return expression;
  }

  #isArrow(): boolean {
    if (this.#token.kind === 'name') return this.#isSign('=>', 1);
    if (!this.#isSign('(')) return false;

    let ahead = 1;
    while (this.#peek(ahead).kind === 'name' || this.#isSign(',', ahead)) ahead += 1;
    return this.#isSign(')', ahead) && this.#isSign('=>', ahead + 1);
  }

  #arrow(): Expression {
    const { line } = this.#token;
    const names: string[] = [];

    if (this.#take('(')) {
      while (!this.#take(')')) {
        names.push(this.#name());
        if (!this.#isSign(')')) this.#expect(',');
      }
    } else names.push(this.#name());

    this.#expect('=>');
    return { kind: 'arrow', line, names, body: this.#expression() };
  }

  #choice(): Expression {
    const test = this.#binary(0);
    if (!this.#take('?')) return test;

    const yes = this.#expression();
    this.#expect(':');
    return { kind: 'choice', line: test.line, test, yes, no: this.#expression() };
  }

  #binary(level: number): Expression {
    const signs = LEVELS[level];
    if (!signs) return this.#unary();

    let left = this.#binary(level + 1);

    while (this.#token.kind === 'sign' && signs.includes(this.#token.text)) {
      const { text: sign, line } = this.#token;
      this.#position += 1;
      left = { kind: 'binary', line, sign, left, right: this.#binary(level + 1) };
    }

    return left;
  }

  #unary(): Expression {
    const signs: string[] = [];
    const { line } = this.#token;

    while (this.#isSign('!') || this.#isSign('-')) {
      signs.push(this.#token.text);
      this.#position += 1;
    }

    return signs.reduceRight<Expression>(
      (operand, sign) => ({ kind: 'unary', line, sign, operand }),
      this.#withMembers(this.#value()),
    );
  }

  #withMembers(start: Expression): Expression {
    let expression = start;

    for (;;) {
      const { line } = this.#token;

      if (this.#take('(')) {
        expression = { kind: 'call', line, callee: expression, inputs: this.#listUntil(')') };
      } else if (this.#take('[')) {
        expression = { kind: 'member', line, object: expression, key: this.#expression() };
        this.#expect(']');
      } else if (this.#take('.') || this.#take('?.')) {
        expression = { kind: 'member', line, object: expression, key: { kind: 'literal', line, value: this.#name() } };
      } else return expression;
    }
  }

  #listUntil(end: string): Expression[] {
    const items: Expression[] = [];

    while (!this.#take(end)) {
      items.push(this.#expression());
      if (!this.#isSign(end)) this.#expect(',');
    }

    return items;
  }

  #value(): Expression {
    const token = this.#token;
    const { line } = token;

    if (token.kind === 'number' || token.kind === 'text') {
      this.#position += 1;
      return { kind: 'literal', line, value: token.value };
    }

    if (token.kind === 'name' && KEYWORD_VALUES.has(token.text)) {
      this.#position += 1;
      return { kind: 'literal', line, value: KEYWORD_VALUES.get(token.text) };
    }

    if (this.#take('[')) return { kind: 'list', line, items: this.#listUntil(']') };
    if (!this.#take('(')) return { kind: 'name', line, name: this.#name() };

    const inside = this.#expression();
    this.#expect(')');
    return inside;
  }
}

/** Throws ConditionError when the code is anything else than a condition. */
export function parseCondition(source: string): Condition {
  if (source.length > MAX_CONDITION_CHARS) throw new ConditionError(CONDITION_PROBLEM.at(CONDITION_PROBLEM.tooLong, 1));

  return new Parser(source).condition();
}
