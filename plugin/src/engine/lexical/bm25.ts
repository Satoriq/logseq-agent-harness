import { searchableTokens, stemOf, wordQuery } from '../../../../core/src/tools/word-search.ts';

export const defaults = {
  body: 1,
  parent: 0.7,
  grandparent: 0.4,
  ancestors: 0.2,
  page: 0.3,
  links: 0.6,
  tags: 0.6,
  children: 0.3,
  k1: 1.2,
  b: 0.5,
};
export type Weights = typeof defaults;
export type Field = Exclude<keyof Weights, 'k1' | 'b'>;
const fields: Field[] = ['body', 'parent', 'grandparent', 'ancestors', 'page', 'links', 'tags', 'children'];
export type DocumentFields = { id: number; uuid: string; fields: Record<Field, string> };
export type WordHit = { uuid: string; heading: boolean; phrase: boolean; score: number };
export type Operation =
  | { page: number; documents: DocumentFields[]; special: string }
  | { include?: string[] | undefined; query: string; weights: Weights; limit: number; offset: number };
export type Reply = { serial: number; hits: WordHit[] };

const MAX_BONUS_TERMS = 4;
const TERM_SMOOTHING = 0.5;
const QUESTION_END = /[?？]$/u;
const INNER_DOT = /(\p{L})\.(?=\p{L})/gu;
const MIN_K1 = 0.05;
const MAX_K1 = 3;
const SCORING_BOUNDS = { k1: [MIN_K1, MAX_K1], b: [0, 1], field: [0, 2] } as const;

export function bounds(key: keyof Weights) {
  return key === 'k1' || key === 'b' ? SCORING_BOUNDS[key] : SCORING_BOUNDS.field;
}

export function weightsOf(raw: unknown): Weights {
  const weights = { ...defaults };
  if (!raw || typeof raw !== 'object') return weights;

  for (const key of Object.keys(weights) as (keyof Weights)[]) {
    const value = (raw as Partial<Weights>)[key];
    const [low, high] = bounds(key);
    if (typeof value === 'number' && Number.isFinite(value)) weights[key] = Math.max(low, Math.min(high, value));
  }

  return weights;
}

function compactHeading(text: string): string {
  return text.trim().replace(QUESTION_END, '').replace(INNER_DOT, '$1');
}

// One immutable segment per page. Replacing a page drops its obsolete words and frequencies together.
function segment(documents: DocumentFields[]) {
  const lengths = new Uint32Array(documents.length * fields.length);
  const totals = new Float64Array(fields.length);
  const terms = new Map<string, number[]>();
  const rows = documents.map(({ id, uuid, fields: values }, row) => {
    fields.forEach((key, f) => {
      const frequencies = new Map<string, number>();

      for (const word of searchableTokens(values[key])) {
        const term = stemOf(word);
        frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
        const slot = row * fields.length + f;
        lengths[slot] = (lengths[slot] ?? 0) + 1;
        totals[f] = (totals[f] ?? 0) + 1;
      }

      for (const [term, frequency] of frequencies) {
        let list = terms.get(term);
        if (!list) terms.set(term, (list = []));

        list.push(row * fields.length + f, frequency);
      }
    });
    return { id, uuid, body: values.body.toLowerCase() };
  });
  const offsets = new Map<string, number>();
  const postings = new Uint32Array(Array.from(terms.values()).reduce((sum, list) => sum + 1 + list.length, 0));
  let cursor = 0;

  for (const [term, list] of terms) {
    offsets.set(term, cursor);
    postings[cursor++] = list.length;
    postings.set(list, cursor);
    cursor += list.length;
  }

  return { rows, lengths, totals, postings, offsets };
}

type Segment = ReturnType<typeof segment>;
type Match = { doc: Segment['rows'][number]; tf: number; bodyTerms: number; score: number };
type Ranked = WordHit & { id: number; direct: boolean };
type Query = Extract<Operation, { query: string }>;
type Accumulator = { matches: Map<number, Match>; found: Match[]; factors: number[]; weights: Weights };

function numberAt(array: Uint32Array | number[], index: number) {
  return array[index] ?? 0;
}

function collect(page: Segment, term: string, { matches, found, factors, weights }: Accumulator) {
  const start = page.offsets.get(term);
  if (start === undefined) return;

  const end = start + 1 + numberAt(page.postings, start);

  for (let i = start + 1; i < end; i += 2) {
    const slot = numberAt(page.postings, i);
    const f = slot % fields.length;
    const field = fields[f];
    const doc = page.rows[Math.floor(slot / fields.length)];
    if (!field || !doc || !weights[field]) continue;

    let match = matches.get(doc.id);
    if (!match) matches.set(doc.id, (match = { doc, tf: 0, score: 0, bodyTerms: 0 }));
    if (!match.tf) found.push(match);

    const norm = 1 - weights.b + numberAt(page.lengths, slot) * numberAt(factors, f);
    match.tf += (weights[field] * numberAt(page.postings, i + 1)) / norm;
    if (field === 'body') match.bodyTerms += 1;
  }
}

function rank({ doc, score, bodyTerms }: Match, phrase: string, bonus: number): Ranked {
  const direct = bodyTerms > 0;
  const { id, uuid, body } = doc;
  const position = direct ? body.indexOf(phrase) : -1;
  return {
    id,
    uuid,
    score: score + bonus,
    direct,
    phrase: position >= 0,
    heading: direct && compactHeading(body) === compactHeading(phrase),
  };
}

export class LexicalIndex {
  readonly #pages = new Map<number, Segment>();
  readonly #special = new Map<number, string>();
  readonly #totals = new Float64Array(fields.length);
  #count = 0;

  replace(page: number, documents: DocumentFields[], special = ''): void {
    if (special && documents.length) this.#special.set(page, special);
    else this.#special.delete(page);

    const old = this.#pages.get(page);
    const replacement = segment(documents);
    this.#count += replacement.rows.length - (old?.rows.length ?? 0);
    fields.forEach((_, i) => {
      this.#totals[i] = (this.#totals[i] ?? 0) + (replacement.totals[i] ?? 0) - (old?.totals[i] ?? 0);
    });
    if (documents.length) this.#pages.set(page, replacement);
    else this.#pages.delete(page);
  }

  // Remove inaccessible page lengths and counts before computing any term statistics.
  #corpus(include: readonly string[] = []) {
    const excluded = new Set<Segment>();
    const totals = this.#totals.slice();
    let count = this.#count;

    for (const [id, name] of this.#special) {
      const page = this.#pages.get(id);
      if (!page || include.includes(name)) continue;

      excluded.add(page);
      count -= page.rows.length;
      totals.forEach((value, i) => {
        totals[i] = value - (page.totals[i] ?? 0);
      });
    }

    return { count, totals, pages: [...this.#pages.values()].filter((page) => !excluded.has(page)) };
  }

  search({ query, weights, limit, offset, include }: Query): WordHit[] {
    const { count, totals, pages } = this.#corpus(include);
    const { phrase, words } = wordQuery(query);
    const { k1, b: normalization } = weights;
    const factors = fields.map((_, i) => (normalization * count) / Math.max(1, totals[i] ?? 0));
    const matches = new Map<number, Match>();

    const terms = new Set(words.map((word) => word.stem));
    let totalIdf = 0;

    for (const term of terms) {
      const found: Match[] = [];
      const accumulator = { matches, found, factors, weights };
      for (const page of pages) collect(page, term, accumulator);
      const idf = Math.log1p((count - found.length + TERM_SMOOTHING) / (found.length + TERM_SMOOTHING));

      totalIdf += idf;

      for (const match of found) {
        match.score += (idf * (k1 + 1) * match.tf) / (k1 + match.tf);
        match.tf = 0;
      }
    }

    // Give full body coverage one extra vote per distinct term, independent of block length.
    const bonus = terms.size >= 2 && terms.size <= MAX_BONUS_TERMS ? totalIdf * weights.body : 0;
    const results = Array.from(matches.values(), (match) =>
      rank(match, phrase, match.bodyTerms === terms.size ? bonus : 0),
    );
    results.sort(
      (a, b) =>
        Number(b.heading) - Number(a.heading) ||
        Number(b.phrase) - Number(a.phrase) ||
        b.score - a.score ||
        Number(b.direct) - Number(a.direct) ||
        b.id - a.id,
    );
    return results
      .slice(offset, offset + limit)
      .map(({ uuid, heading, phrase: exactPhrase, score }) => ({ uuid, heading, phrase: exactPhrase, score }));
  }
}
