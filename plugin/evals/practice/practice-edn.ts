import { dayTitle } from '../eval-notes.ts';
import { storedLinks } from './graph-state.ts';
import {
  BLOCKS_PER_IMPORT,
  CHECKED,
  EDN_TYPE,
  PRACTICE_SCHEMA,
  START_HOUR,
  TASK_PROPERTY,
  VALUE_SEPARATOR,
} from './practice-constants.ts';
import type { GraphSchema, PropertyKind } from './practice-constants.ts';
import { flattenPractice, journalNumber, pageUuid } from './practice-notes.ts';
import type { PracticeBlock, PracticePage, Properties } from './practice-notes.ts';

/** Writes the practice notes in the form that `logseq graph import --type=edn` reads. */

const SPACES = / /gu;

const MINUTES_PER_HOUR = 60;

const ednText = (text: string): string => JSON.stringify(text);
const ednUuid = (uuid: string): string => `#uuid ${ednText(uuid)}`;
const pageReference = (title: string): string => `[:block/uuid ${ednUuid(pageUuid(title))}]`;

/** "In Review" is `in-review` in the names of Logseq's own choices. */
const choice = (property: string, value: string): string =>
  `:logseq.property/${property}.${value.toLowerCase().replace(SPACES, '-')}`;

/** The import takes a name without spaces here. The title has the real one. */
const ownProperty = (name: string): string => `:user.property/${name.replace(SPACES, '-')}`;

/** Local time, so that the day is the same one everywhere. */
export function timeOn(day: string, minutes = 0): number {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date, START_HOUR, minutes).getTime();
}

function ednValue(kind: PropertyKind, value: string): string {
  switch (kind) {
    case 'text':
      return ednText(value);
    case 'number':
      return value;
    case 'checkbox':
      return String(value === CHECKED);
    case 'day':
      return pageReference(dayTitle(value));
    case 'page':
      return pageReference(value);
    case 'pages':
      return `#{${value.split(VALUE_SEPARATOR).map(pageReference).join(' ')}}`;
  }
}

const ednTimes = (time: number): string => `:block/created-at ${time} :block/updated-at ${time}`;

/** Whole pages, as many as fit into one import. */
function groupPages(pages: readonly PracticePage[]): PracticePage[][] {
  const groups: PracticePage[][] = [];
  let size = BLOCKS_PER_IMPORT;

  for (const page of pages.filter(({ blocks }) => blocks.length > 0)) {
    const count = flattenPractice(page.blocks).length;

    if (size + count > BLOCKS_PER_IMPORT) {
      groups.push([]);
      size = 0;
    }

    groups.at(-1)?.push(page);
    size += count;
  }

  return groups;
}

/** Writes one graph. Every import repeats its properties and tags, because each one is checked alone. */
class GraphImports {
  readonly #schema: GraphSchema;
  #written = 0;

  constructor(schema: GraphSchema) {
    this.#schema = schema;
  }

  /** A minute later for each block, so that Logseq has an order for blocks of the same day. */
  #minutes(): number {
    this.#written += 1;
    return this.#written % MINUTES_PER_HOUR;
  }

  #property([name, value]: [string, string]): string {
    if (name === TASK_PROPERTY.deadline) return `:logseq.property/${name} ${new Date(`${value}T00:00`).getTime()}`;

    if (name === TASK_PROPERTY.status || name === TASK_PROPERTY.priority) {
      return `:logseq.property/${name} ${choice(name, value)}`;
    }

    const kind = this.#schema.properties.get(name);
    if (kind === undefined) throw new Error(`The practice graph has no property "${name}"`);

    return `${ownProperty(name)} ${ednValue(kind, value)}`;
  }

  #facts(tags: readonly string[], properties: Properties): string {
    const isTask = Object.hasOwn(properties, TASK_PROPERTY.status);
    const names = [...(isTask ? [':logseq.class/Task'] : []), ...tags.map((tag) => `:user.class/${tag}`)];
    const values = Object.entries(properties).map((property) => this.#property(property));
    return [
      names.length > 0 ? `:build/tags [${names.join(' ')}]` : '',
      values.length > 0 ? `:build/properties {${values.join(' ')}}` : '',
    ].join(' ');
  }

  #block({ uuid, text, tags, properties, written, children, shows }: PracticeBlock): string {
    const line = `:block/title ${ednText(storedLinks(text))} :block/uuid ${ednUuid(uuid)} :build/keep-uuid? true`;
    const facts = `${ednTimes(timeOn(written, this.#minutes()))} ${this.#facts(tags, properties)}`;
    const nested = children.length === 0 ? '' : `:build/children [${this.#blocks(children)}]`;
    const link = shows === undefined ? '' : ` :block/link [:block/uuid ${ednUuid(shows)}]`;
    return `{${line} ${facts} ${nested}${link}}`;
  }

  #blocks(blocks: readonly PracticeBlock[]): string {
    return blocks.map((block) => this.#block(block)).join('\n');
  }

  #page({ uuid, title, day, tags, properties, written, above }: PracticePage): string {
    if (day !== null) return `{:build/journal ${journalNumber(day)}}`;

    const name = `:block/title ${ednText(title)} :block/uuid ${ednUuid(uuid)} :build/keep-uuid? true`;
    const parent = above === undefined ? '' : ` :block/parent ${pageReference(above)}`;
    return `{${name} ${ednTimes(timeOn(written))} ${this.#facts(tags, properties)}${parent}}`;
  }

  #definitions(): string {
    const properties = [...this.#schema.properties].map(([name, kind]) => {
      const count = kind === 'pages' ? 'many' : 'one';
      const type = `:logseq.property/type ${EDN_TYPE[kind]} :db/cardinality :db.cardinality/${count}`;
      return `${ownProperty(name)} {${type} :block/title ${ednText(name)}}`;
    });
    const classes = [...this.#schema.tags].map(([tag, names]) => {
      const above = this.#schema.tagsAbove?.get(tag);
      const parent = above === undefined ? '' : ` :build/class-extends [:user.class/${above}]`;
      const shown = names.map(ownProperty).join(' ');
      return `:user.class/${tag} {:block/title ${ednText(tag)} :build/class-properties [${shown}]${parent}}`;
    });
    return `:properties {${properties.join('\n')}} :classes {${classes.join('\n')}}`;
  }

  #import(pages: readonly PracticePage[], blocksOf: (page: PracticePage) => string): string {
    const entries = pages.map((page) => `{:page ${this.#page(page)} :blocks [${blocksOf(page)}]}`);
    return `{${this.#definitions()}\n:pages-and-blocks [${entries.join('\n')}]}`;
  }

  /** In their order: first all pages without their blocks, so that every link finds its page. */
  write(pages: readonly PracticePage[]): string[] {
    return [
      this.#import(pages, () => ''),
      ...groupPages(pages).map((group) => this.#import(group, ({ blocks }) => this.#blocks(blocks))),
    ];
  }
}

export const practiceImports = (pages: readonly PracticePage[], schema: GraphSchema = PRACTICE_SCHEMA): string[] =>
  new GraphImports(schema).write(pages);
