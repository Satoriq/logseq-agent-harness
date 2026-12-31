import { readFile } from 'node:fs/promises';
import { BACKGROUND_WRITTEN } from '../practice/practice-constants.ts';
import { parsePractice } from '../practice/practice-notes.ts';
import type { PracticeBlock } from '../practice/practice-notes.ts';
import type { Probe } from './cases.ts';

type Scenario = [
  key: string,
  code: string,
  cause: string,
  action: string,
  nearCode: string,
  decoy: string,
  question: string,
  translated: string,
  both: string,
];
const DECOY = 3;

export function publicBlocks(blocks: PracticeBlock[]): PracticeBlock[] {
  return blocks.flatMap((block) => (block.tags.includes('private') ? [] : [block, ...publicBlocks(block.children)]));
}

export async function hybridCases() {
  const rows = JSON.parse(await readFile(new URL('./hybrid.json', import.meta.url), 'utf8')) as Scenario[];
  const probes: Probe[] = [];
  const pages = rows.flatMap(([key, code, cause, action, similar, empty, question, translated, both], index) => {
    const lines = [`${code} ${cause}`, `${code} ${action}`, similar, `${code} ${empty}`];
    const order = index % 2 ? [2, DECOY, 1, 0] : [0, 1, DECOY, 2];
    const markdown = [`# Field report ${key}`, ...order.map((i) => `- ${lines[i]} ^trial-${key}-${i}`)].join('\n');
    const [page] = parsePractice(markdown, BACKGROUND_WRITTEN);
    if (!page) throw new Error(key);

    const first = page.blocks[order.indexOf(0)]?.uuid;
    const second = page.blocks[order.indexOf(1)]?.uuid;
    if (!first || !second) throw new Error(key);

    const add = (group: string, query: string, answers = [[first]]) =>
      probes.push({ id: `trial-${key}-${group}`, group, query, answers });
    add('paraphrase', question);
    add('identifier', `${code} ${question}`);
    add('translated', translated);
    add('mixed', `${code} ${translated}`);
    add('two-block', `${code} ${both}`, [[first], [second]]);
    add('noisy', `${question} ${code} ${empty}`);
    return page;
  });
  return { pages, probes };
}
