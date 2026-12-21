import { OFFSET_ARG, searchPage } from './search-results.ts';
import type { GNode, PropValue, PropertyInfo, Ref } from '../graph/graph-entities.ts';
import { canSet, resolveProperty, typeLabel } from '../graph/graph-properties.ts';
import type { ToolDef, ToolOutput } from '../contracts/tool.ts';
import { ACCESS_PROPERTY } from '../policy/privacy-policy.ts';
import { HIDDEN_MARK, redactRefs } from '../policy/privacy-redaction.ts';
import { PAGE_LINK_WRAPPER } from '../shared/text-patterns.ts';
import type { ReadToolDeps } from './graph-read-contracts.ts';
import { inRange } from './graph-read-filters.ts';
import type { ValueRange } from './graph-read-filters.ts';
import { renderGraphHitLines, visibleGraphItems } from './graph-hit-rendering.ts';
import {
  IDS_ARG,
  MAX_DISCOVERY_RESULTS,
  MAX_STANDARD_RESULTS,
  linesOutput,
  quotedArgument,
  readRun,
  wantsIds,
} from './graph-read-request.ts';
import type { ReadRequest } from './graph-read-request.ts';
import { hiddenRefTargets, valueText } from './graph-read-rendering.ts';
import { objectInput, limitProperty } from './input-schema.ts';
import { argInt, argString, ToolInputError } from './tool-contracts.ts';

const MAX_PROPERTY_LABEL_CHARS = 30;
const ALIAS_PROPERTY_IDENT = 'block/alias';

function isAccessProperty(property: PropertyInfo): boolean {
  return property.title.toLowerCase() === ACCESS_PROPERTY;
}

/** A property is also a page: rules that hide that page hide the property too. */
async function propertyPages(
  dependencies: ReadToolDeps,
  properties: readonly PropertyInfo[],
): Promise<Map<number, GNode>> {
  const userPropertyIds = properties.filter((property) => !property.builtIn).map((property) => property.id);
  const pages = await dependencies.reader.byIds(userPropertyIds);
  return new Map(pages.map((page) => [page.id, page]));
}

/** A property that a rule hides by name answers like one that doesn't exist. */
async function isHiddenProperty({ dependencies, collector }: ReadRequest, property: PropertyInfo): Promise<boolean> {
  if (property.builtIn) return false;

  const page = (await propertyPages(dependencies, [property])).get(property.id);
  return page === undefined || collector.hidesProperty(page);
}

export function searchPropertiesTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'search_properties',
    kind: 'read',
    description: 'Search property names, types and choices without exposing hidden property values.',
    inputSchema: objectInput(
      { offset: OFFSET_ARG, query: { type: 'string' }, limit: limitProperty(MAX_DISCOVERY_RESULTS) },
      ['query'],
    ),
    label: (args) => `searching properties ${quotedArgument(args.query)}`,
    run: readRun(dependencies, searchProperties),
  };
}

async function searchProperties(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies, collector } = request;
  const query = argString(args, 'query', { required: true, max: 300 });
  const limit = argInt(args, 'limit', { min: 1, max: 100, fallback: 30 });
  const offset = argInt(args, 'offset', { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
  let skipped = 0;
  const needle = query.toLocaleLowerCase();
  const matching = [...(await dependencies.reader.properties()).values()].filter(
    (property) => property.title.toLocaleLowerCase().includes(needle) && !isAccessProperty(property),
  );
  const pages = await propertyPages(dependencies, matching);
  const lines: string[] = [];

  for (const property of matching) {
    const page = pages.get(property.id);

    if (!property.builtIn && (!page || !collector.isVisible(page, []))) {
      collector.markHidden();
      continue;
    }

    if (skipped < offset) {
      skipped += 1;
      continue;
    }

    if (lines.length >= limit) {
      collector.markResultLimit(limit);
      lines.unshift(`Next offset: ${offset + limit}`);
      break;
    }

    if (page) collector.markSent(page);

    const note = dependencies.policy.isProtectedProperty(property.title) ? ' (privacy controlled)' : '';
    lines.push(`- property ${property.title} — ${typeLabel(property)}${note}`);
  }

  return linesOutput(request, lines, 'No matching visible properties.');
}

export function listPropertiesTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_properties',
    kind: 'read',
    description:
      'List the properties in this graph: name, value type or allowed choices, and whether you can set it (with update_blocks set_properties). ' +
      'Use before setting a property you have not seen yet.',
    inputSchema: objectInput({}),
    label: () => 'listing properties',
    run: readRun(dependencies, listProperties),
  };
}

async function listProperties(request: ReadRequest): Promise<ToolOutput> {
  const { dependencies, collector } = request;
  const properties = [...(await dependencies.reader.properties()).values()]
    .filter((property) => !isAccessProperty(property))
    .sort((first, second) => first.title.localeCompare(second.title));
  const pages = await propertyPages(dependencies, properties);
  const userProperties = properties.filter((property) => {
    if (property.builtIn) return false;

    const page = pages.get(property.id);
    const isVisible = page !== undefined && collector.isVisible(page, []);
    if (!isVisible) collector.markHidden();

    return isVisible;
  });
  const builtInLines = properties
    .filter((property) => property.builtIn)
    .flatMap((property) => builtInPropertyLine(dependencies, property));
  const userLines = userProperties.map((property) => userPropertyLine(dependencies, property));
  return collector.output(
    [
      'Your properties:',
      ...(userLines.length ? userLines : ['(none)']),
      'Built-in:',
      ...(builtInLines.length ? builtInLines : ['(none)']),
    ].join('\n'),
  );
}

/** Only the built-ins that matter on ordinary blocks: the settable ones and alias. */
function builtInPropertyLine(dependencies: ReadToolDeps, property: PropertyInfo): string[] {
  const isSettable = canSet(property) && !dependencies.policy.isProtectedProperty(property.title);
  if (!isSettable && property.ident !== ALIAS_PROPERTY_IDENT) return [];

  return [`- ${property.title} — ${typeLabel(property)}${isSettable ? '' : ' (read-only)'}`];
}

function userPropertyLine(dependencies: ReadToolDeps, property: PropertyInfo): string {
  const line = `- ${property.title} — ${typeLabel(property)}`;

  if (dependencies.policy.isProtectedProperty(property.title)) {
    return `${line} (privacy setting: only the user changes it)`;
  }

  return canSet(property) ? line : `${line} (read-only)`;
}

export function findByPropertyTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'find_by_property',
    kind: 'read',
    description:
      'Find blocks and pages that have a property, optionally with a value (case-insensitive, matches part of the value) ' +
      'or a range (from/to: dates like 2026-11-01, or numbers). Returns them with all their property values. ' +
      'E.g. {"name":"priority","value":"high"} or {"name":"deadline","from":"2026-11-01","to":"2026-11-07"}.',
    inputSchema: objectInput(
      {
        name: { type: 'string', description: 'Property name, e.g. "priority"' },
        value: { type: 'string', description: 'Text the value should contain' },
        from: { type: 'string', description: 'Lowest value (date YYYY-MM-DD, or a number)' },
        to: {
          type: 'string',
          description: 'Highest value (date YYYY-MM-DD, or a number); a date includes that whole day',
        },
        offset: OFFSET_ARG,
        limit: limitProperty(MAX_STANDARD_RESULTS, 'Max results (default 20)'),
        include_ids: IDS_ARG,
      },
      ['name'],
    ),
    label: (args) => {
      const value = args.value ? ` = ${quotedArgument(args.value, MAX_PROPERTY_LABEL_CHARS)}` : '';
      return `finding ${quotedArgument(args.name, MAX_PROPERTY_LABEL_CHARS)}${value}`;
    },
    run: readRun(dependencies, findByProperty),
  };
}

type PropertyFilter = { value: string; range: ValueRange; isNumeric: boolean };

function propertyFilter(args: Record<string, unknown>, property: PropertyInfo): PropertyFilter {
  const value = argString(args, 'value', { required: false, max: 300 });
  const range: ValueRange = {
    from: argString(args, 'from', { required: false, max: 40 })?.trim(),
    to: argString(args, 'to', { required: false, max: 40 })?.trim(),
  };
  return {
    value: value?.trim().toLowerCase().replace(PAGE_LINK_WRAPPER, '$1') ?? '',
    range,
    isNumeric: property.type === 'number',
  };
}

async function findByProperty(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies, collector } = request;
  const name = argString(args, 'name', { required: true, max: 200 });
  const limit = argInt(args, 'limit', { min: 1, max: 50, fallback: 20 });
  const property = resolveProperty(await dependencies.reader.properties(), name);

  if (!property || isAccessProperty(property) || (await isHiddenProperty(request, property))) {
    return collector.output(`No property named "${name}". (list_properties shows them all.)`);
  }

  const filter = propertyFilter(args, property);
  requireNumericRange(filter);
  const ids = await dependencies.reader.withProperty(property.ident, Number.MAX_SAFE_INTEGER);
  const hiddenRefs = new Map<number, Ref>();
  const { nodes, continuation } = await searchPage(request, ids, {
    limit,
    match: async (batch) => {
      const hidden = await hiddenRefTargets(dependencies, collector, batch);
      for (const [id, ref] of hidden) hiddenRefs.set(id, ref);
      return batch.filter((node) =>
        node.properties
          .find((entry) => entry.info.ident === property.ident)
          ?.values.some((value) => matchesFilter(value, hidden, filter)),
      );
    },
  });
  const shown = visibleGraphItems(collector, nodes, { limit });
  const lines = renderGraphHitLines(shown, hiddenRefs, { view: 'values', includeIds: wantsIds(request) });
  return linesOutput(request, [...continuation, ...lines], nothingFoundText(property, filter));
}

function requireNumericRange({ isNumeric, range }: PropertyFilter): void {
  const hasTextBoundary = [range.from, range.to].some(
    (boundary) => boundary !== undefined && !Number.isFinite(Number(boundary)),
  );
  if (isNumeric && hasTextBoundary) throw new ToolInputError('"from"/"to" must be numbers for this property');
}

function matchesFilter(propertyValue: PropValue, hiddenRefs: Map<number, Ref>, filter: PropertyFilter): boolean {
  const displayedValue = valueText(propertyValue, hiddenRefs);
  if (displayedValue === HIDDEN_MARK) return false;

  // Keep dates and numbers comparable, but never match text removed from a linked label.
  const comparableValue = propertyValue.target
    ? redactRefs(propertyValue.text, [...hiddenRefs.values()]).text
    : displayedValue;
  return (
    comparableValue.toLowerCase().includes(filter.value) && inRange(comparableValue, filter.range, filter.isNumeric)
  );
}

function nothingFoundText(property: PropertyInfo, { value, range }: PropertyFilter): string {
  const valueNote = value ? ` containing "${value}"` : '';
  return `Nothing visible has ${property.title}${valueNote}${range.from || range.to ? ' in that range' : ''}.`;
}
