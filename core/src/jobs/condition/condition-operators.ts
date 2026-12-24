import { MAX_CONDITION_TEXT_CHARS } from './condition-constants.ts';

/** What the signs between two values do. */

type Operator = (left: unknown, right: unknown) => unknown;

function isSameValue(left: unknown, right: unknown): boolean {
  // As with `==` in JavaScript, "no value" is one thing.
  return left === right || (left ?? right ?? null) === null;
}

/** Only two numbers or two texts can be compared. Anything else is simply not larger or smaller. */
function comparison(test: (order: number) => boolean): Operator {
  return (left, right) => {
    if (typeof left === 'number' && typeof right === 'number') return test(left - right);
    if (typeof left !== 'string' || typeof right !== 'string') return false;

    if (left === right) return test(0);

    return test(left < right ? -1 : 1);
  };
}

function calculation(calculate: (left: number, right: number) => number): Operator {
  return (left, right) => calculate(numberFrom(left), numberFrom(right));
}

function numberFrom(value: unknown): number {
  return typeof value === 'number' ? value : Number.NaN;
}

function textFrom(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function sum(left: unknown, right: unknown): unknown {
  if (typeof left === 'number' && typeof right === 'number') return left + right;

  return `${textFrom(left)}${textFrom(right)}`.slice(0, MAX_CONDITION_TEXT_CHARS);
}

const OPERATORS: ReadonlyMap<string, Operator> = new Map<string, Operator>([
  ['==', isSameValue],
  ['===', isSameValue],
  ['!=', (left, right) => !isSameValue(left, right)],
  ['!==', (left, right) => !isSameValue(left, right)],
  ['<', comparison((order) => order < 0)],
  ['<=', comparison((order) => order <= 0)],
  ['>', comparison((order) => order > 0)],
  ['>=', comparison((order) => order >= 0)],
  ['+', sum],
  ['-', calculation((left, right) => left - right)],
  ['*', calculation((left, right) => left * right)],
  ['/', calculation((left, right) => left / right)],
  ['%', calculation((left, right) => left % right)],
]);

/** Undefined for a sign that no condition can have. */
export function operatorOf(sign: string): Operator | undefined {
  return OPERATORS.get(sign);
}

/** Whether the left value of `&&`, `||` or `??` is the answer already. */
export function isDecided(sign: string, left: unknown): boolean {
  if (sign === '&&') return !left;

  return sign === '||' ? Boolean(left) : left !== null && left !== undefined;
}
