import { isRecord } from '../../shared/guards.ts';
import { CHARS_PER_STEP, CONDITION_PROBLEM, MAX_CONDITION_STEPS } from './condition-constants.ts';
import { ConditionError } from './condition-error.ts';
import { methodOf } from './condition-methods.ts';
import type { Callback } from './condition-methods.ts';
import { checkNames } from './condition-names.ts';
import { isDecided, operatorOf } from './condition-operators.ts';
import { parseCondition } from './condition-parser.ts';
import type { Expression } from './condition-parser.ts';
import { fail } from './condition-tokens.ts';
import { CONDITION_FUNCTIONS, EXAMPLE_VIEW, rootsOf } from './condition-values.ts';
import type { ConditionView } from './condition-values.ts';

/**
 * Runs a condition that a model or the user wrote. The code looks like JavaScript, but it is never given to
 * JavaScript: this file walks through it and knows only notes, texts, lists and numbers. So it cannot read files,
 * reach the network, change a note or run forever, whoever wrote it. All it can do is answer yes or no.
 */

export { ConditionError } from './condition-error.ts';
export type { ConditionBlock, ConditionView } from './condition-values.ts';

type Names = ReadonlyMap<string, unknown>;
type Of<Kind extends Expression['kind']> = Extract<Expression, { kind: Kind }>;

/** A function in the code. Only the methods of a list call it. */
class Arrow {
  readonly names: readonly string[];
  readonly body: Expression;
  readonly known: Names;

  constructor({ names, body }: Of<'arrow'>, known: Names) {
    this.names = names;
    this.body = body;
    this.known = known;
  }
}

const LOGIC = new Set(['&&', '||', '??']);

class ConditionRun {
  readonly #view: ConditionView;
  #steps = 0;

  constructor(view: ConditionView) {
    this.#view = view;
  }

  answer(source: string): boolean {
    const { constants, result } = parseCondition(source);
    let known = rootsOf(this.#view);
    checkNames({ constants, result }, known);

    for (const { name, value } of constants) {
      if (known.has(name)) fail(CONDITION_PROBLEM.assigned(name), value.line);

      known = new Map([...known, [name, this.#value(value, known)]]);
    }

    const answer = this.#value(result, known);
    return answer instanceof Arrow ? fail(CONDITION_PROBLEM.noAnswer, result.line) : Boolean(answer);
  }

  #count(amount: number, line: number): void {
    this.#steps += amount;
    if (this.#steps > MAX_CONDITION_STEPS) fail(CONDITION_PROBLEM.tooMuch, line);
  }

  #value(expression: Expression, known: Names): unknown {
    this.#count(1, expression.line);

    switch (expression.kind) {
      case 'literal':
        return expression.value;
      case 'list':
        return expression.items.map((item) => this.#value(item, known));
      case 'name':
        return this.#named(expression, known);
      case 'member':
        return this.#member(expression, known);
      case 'call':
        return this.#call(expression, known);
      case 'arrow':
        return new Arrow(expression, known);
      case 'unary':
      case 'binary':
      case 'choice':
        return this.#combined(expression, known);
    }
  }

  #combined(expression: Of<'unary' | 'binary' | 'choice'>, known: Names): unknown {
    if (expression.kind === 'unary') return this.#unary(expression, known);
    if (expression.kind === 'binary') return this.#binary(expression, known);

    const { test, yes, no } = expression;
    return this.#value(this.#value(test, known) ? yes : no, known);
  }

  #named({ name, line }: Of<'name'>, known: Names): unknown {
    return known.has(name) ? known.get(name) : fail(CONDITION_PROBLEM.name(name), line);
  }

  #member({ object, key, line }: Of<'member'>, known: Names): unknown {
    const [value, name] = [this.#value(object, known), this.#value(key, known)];
    if (value === null || value === undefined) return undefined;
    if (value instanceof Map) return (value as Names).get(String(name).toLowerCase()) ?? [];
    if (typeof value === 'string' || Array.isArray(value)) return partOf(value, name, key);

    // Only fields that the note's copy has itself, so nothing behind an object can be reached.
    const isField = isRecord(value) && !(value instanceof Arrow) && Object.hasOwn(value, String(name));
    return isField ? value[String(name)] : fail(CONDITION_PROBLEM.field(writtenName(key)), line);
  }

  #call({ callee, inputs, line }: Of<'call'>, known: Names): unknown {
    if (callee.kind === 'name') {
      const run = CONDITION_FUNCTIONS.get(callee.name) ?? fail(CONDITION_PROBLEM.name(callee.name), line);
      const values = inputs.map((input) => this.#value(input, known));
      this.#count(sizeOf(values[0]), line);
      return run(this.#view, values);
    }

    if (callee.kind !== 'member') return fail(CONDITION_PROBLEM.notAFunction, line);

    const target = this.#value(callee.object, known);
    if ((target ?? null) === null) return undefined;

    const name = String(this.#value(callee.key, known));
    const method = methodOf(target, name) ?? fail(CONDITION_PROBLEM.method(writtenName(callee.key)), line);
    const values = inputs.map((input) => this.#value(input, known));
    this.#count(sizeOf(target), line);
    const result = method({ values, callback: this.#callback(values[0], line) });
    this.#count(sizeOf(result), line);
    return result;
  }

  #callback(value: unknown, line: number): Callback {
    if (!(value instanceof Arrow)) return () => fail(CONDITION_PROBLEM.notAFunction, line);

    const { names, body, known } = value;
    const [itemName, indexName] = names;

    return (item, index) => {
      const own: [string, unknown][] = [
        ...(itemName === undefined ? [] : [[itemName, item] as [string, unknown]]),
        ...(indexName === undefined ? [] : [[indexName, index] as [string, unknown]]),
      ];
      return this.#value(body, new Map([...known, ...own]));
    };
  }

  #unary({ sign, operand }: Of<'unary'>, known: Names): unknown {
    const value = this.#value(operand, known);
    if (sign === '!') return !value;

    return typeof value === 'number' ? -value : Number.NaN;
  }

  #binary({ sign, left, right, line }: Of<'binary'>, known: Names): unknown {
    const first = this.#value(left, known);
    if (LOGIC.has(sign)) return isDecided(sign, first) ? first : this.#value(right, known);

    const calculate = operatorOf(sign) ?? fail(CONDITION_PROBLEM.unexpected(sign), line);
    const result = calculate(first, this.#value(right, known));
    this.#count(sizeOf(result), line);
    return result;
  }
}

/** The name as the code has it. A name that was worked out can be note text, which a message must not carry. */
function writtenName(key: Expression): string {
  return key.kind === 'literal' ? String(key.value) : CONDITION_PROBLEM.workedOut;
}

function partOf(value: string | readonly unknown[], name: unknown, key: Expression): unknown {
  if (name === 'length') return value.length;

  return typeof name === 'number' ? value[name] : fail(CONDITION_PROBLEM.field(writtenName(key)), key.line);
}

/** The work of going through a value once, in steps. */
function sizeOf(value: unknown): number {
  if (typeof value === 'string') return Math.ceil(value.length / CHARS_PER_STEP);

  return Array.isArray(value) ? value.length : 0;
}

/** Whether the condition holds. Throws ConditionError when the code is wrong. */
export function conditionHolds(source: string, view: ConditionView): boolean {
  return new ConditionRun(view).answer(source);
}

/** What is wrong with the code, or null. It is read and tried on an example. */
export function conditionProblem(source: string): string | null {
  try {
    conditionHolds(source, EXAMPLE_VIEW);
    return null;
  } catch (error) {
    if (error instanceof ConditionError) return error.message;

    throw error;
  }
}

const CLOCK_WORDS = /\b(?:now|minutesSince)\b/u;

/** With the clock in it, a condition can become true although nothing changes, so it is looked at again. */
export function usesClock(source: string): boolean {
  return CLOCK_WORDS.test(source);
}
