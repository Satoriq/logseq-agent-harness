import { CONDITION_PROBLEM } from './condition-constants.ts';
import type { Condition, Expression } from './condition-parser.ts';
import { fail } from './condition-tokens.ts';
import { CONDITION_FUNCTIONS } from './condition-values.ts';

/**
 * Looks through the whole code for names that don't exist. Running it on an example would miss those behind an `&&`
 * whose left side is false there.
 */

type Fields = Readonly<Record<string, unknown>>;
type Scope = ReadonlyMap<string, Fields | null>;

type Leaf = Extract<Expression, { kind: 'literal' | 'name' | 'arrow' }>;

function isLeaf(expression: Expression): expression is Leaf {
  return ['literal', 'name', 'arrow'].includes(expression.kind);
}

function partsOf(expression: Exclude<Expression, Leaf>): readonly Expression[] {
  switch (expression.kind) {
    case 'list':
      return expression.items;
    case 'member':
      return [expression.object, expression.key];
    case 'call':
      return expression.callee.kind === 'name' ? expression.inputs : [expression.callee, ...expression.inputs];
    case 'unary':
      return [expression.operand];
    case 'binary':
      return [expression.left, expression.right];
    case 'choice':
      return [expression.test, expression.yes, expression.no];
  }
}

function checkField({ object, key, line }: Extract<Expression, { kind: 'member' }>, scope: Scope): void {
  const fields = object.kind === 'name' ? scope.get(object.name) : null;
  if (!fields || key.kind !== 'literal') return;

  const name = String(key.value);
  if (!Object.hasOwn(fields, name)) fail(CONDITION_PROBLEM.field(name), line);
}

function check(expression: Expression, scope: Scope): void {
  const { kind, line } = expression;
  if (kind === 'name' && !scope.has(expression.name)) fail(CONDITION_PROBLEM.name(expression.name), line);
  if (kind === 'member') checkField(expression, scope);

  if (kind === 'call' && expression.callee.kind === 'name' && !CONDITION_FUNCTIONS.has(expression.callee.name)) {
    fail(CONDITION_PROBLEM.name(expression.callee.name), line);
  }

  if (kind === 'arrow') {
    check(expression.body, new Map([...scope, ...expression.names.map((name) => [name, null] as const)]));
  }

  if (!isLeaf(expression)) {
    for (const part of partsOf(expression)) check(part, scope);
  }
}

/** `roots` are the values the code starts with, such as `note`. Throws ConditionError for the first wrong name. */
export function checkNames({ constants, result }: Condition, roots: ReadonlyMap<string, unknown>): void {
  let scope: Scope = new Map([...roots].map(([name, value]) => [name, value as Fields]));

  for (const { name, value } of constants) {
    check(value, scope);
    scope = new Map([...scope, [name, null]]);
  }

  check(result, scope);
}
