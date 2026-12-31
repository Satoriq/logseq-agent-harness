import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { isSearchModel } from '../eval-search.ts';
import { hybridCases, publicBlocks } from './hybrid-cases.ts';
import { indexedWords } from './lexical.ts';
import { logseqScores } from './logseq.ts';
import { report as reportRankings, runHybrid } from './hybrid.ts';
import { isLabel } from '../option-values.ts';
import { LogseqRoot } from '../practice/logseq-root.ts';
import { workInPlaces } from '../practice/open-things.ts';
import { PRACTICE_GRAPH } from '../practice/practice-constants.ts';
import { practiceImports } from '../practice/practice-edn.ts';
import { importTemplate, practiceFingerprint } from '../practice/practice-graph.ts';
import { checksVersion, programVersion } from '../program-version.ts';
import { mean, writeSheet } from '../score-sheet.ts';
import type { SheetItem } from '../score-sheet.ts';
import { PracticeTools } from '../tools/practice-tools.ts';
import { SEARCHES_AT_ONCE } from '../tools/tool-constants.ts';
import { DEPTH } from './ranking.ts';
import { score } from './score.ts';
import { demoCases } from './cases.ts';
import type { Probe } from './cases.ts';

const HASH_LENGTH = 16;
const DECIMALS = 3;
const {
  values: { label, hybrid, logseq, orchestrator },
} = parseArgs({
  options: {
    orchestrator: { type: 'boolean' },
    logseq: { type: 'boolean' },
    hybrid: { type: 'string' },
    label: { type: 'string', default: 'now' },
  },
});
if (!isLabel(label)) throw new Error('Invalid Demo run label');

async function snapshot(folder: string) {
  const destination = join(folder, 'graphs', PRACTICE_GRAPH);
  await mkdir(destination, { recursive: true });
  const file = join(destination, 'db.sqlite');
  const source = new DatabaseSync(join(homedir(), 'logseq', 'graphs', 'Demo', 'db.sqlite'), { readOnly: true });

  try {
    await backup(source, file);
  } finally {
    source.close();
  }

  return createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
    .slice(0, HASH_LENGTH);
}

async function verify(folder: string, probes: Probe[]) {
  const root = new LogseqRoot(folder);

  try {
    const rows = (await root.query(
      PRACTICE_GRAPH,
      '[:find ?u :where [?b :block/page] [?b :block/uuid ?u]]',
    )) as string[][];
    const ids = new Set(rows.flat());
    const missing = probes.filter((p) => p.answers.flat().some((id) => !ids.has(id)));

    if (missing.length) {
      throw new Error(`Missing imported targets for ${missing.length} searches including ${missing[0]?.id}`);
    }

    console.log(ids.size, 'blocks,', probes.length, 'searches');
    return ids;
  } finally {
    await root.stopServer(PRACTICE_GRAPH);
  }
}

async function run(folder: string, probes: Probe[], allowed?: Set<string>) {
  const results: SheetItem[] = [];
  const tools = await PracticeTools.open(folder, null);

  try {
    await workInPlaces([...probes.entries()], { places: SEARCHES_AT_ONCE }, async ([index, probe]) => {
      const { sentUuids } = await tools.search('words', probe.query);
      const ids = allowed ? [...new Set(sentUuids.filter((id) => allowed.has(id)))].slice(0, DEPTH) : sentUuids;
      const item = score(probe, ids);
      if (allowed) item.costs.results = ids.length;

      results[index] = item;
    });
  } finally {
    await tools.close();
  }

  return results;
}

function report(results: SheetItem[]) {
  const groups = Map.groupBy(results, (item) => item.group);
  groups.set(
    'questions',
    results.filter((item) => !['generated pairs', 'length', 'frequency', 'revisions', 'codes'].includes(item.group)),
  );
  groups.set('all', results);
  console.table(
    [...groups].map(([group, items]) => {
      const average = (metric: (item: SheetItem) => number) => mean(items.map(metric)).toFixed(DECIMALS);
      return {
        group,
        n: items.length,
        first: average((i) => mean(i.passes)),
        top5: average((i) => i.costs['top 5'] ?? 0),
        top10: average((i) => i.costs['top 10'] ?? 0),
        mrr: average((i) => i.costs['reciprocal rank'] ?? 0),
        recall5: average((i) => mean(i.shares)),
        allFound: average((i) => i.costs['all found'] ?? 0),
      };
    }),
  );
}

const { pages, probes } = await demoCases();
const documents = new Map<string, string>();

if ([orchestrator, logseq, hybrid !== undefined].filter(Boolean).length > 1) {
  throw new Error('Choose one of --orchestrator, --logseq or --hybrid');
}

if (orchestrator || logseq || hybrid !== undefined) {
  if (hybrid !== undefined && !isSearchModel(hybrid)) throw new Error('Use --hybrid=gemma or --hybrid=qwen');

  const extra = await hybridCases();
  pages.push(...extra.pages);
  probes.push(...extra.probes);

  for (const page of pages.filter((p) => !p.tags.includes('private'))) {
    for (const block of publicBlocks(page.blocks)) documents.set(block.uuid, block.text);
  }
}

const imports = practiceImports(pages);
const folder = await mkdtemp(join(tmpdir(), 'logseq-demo-'));

try {
  const about = {
    eval: 'demo',
    label,
    program: await programVersion(),
    checks: await checksVersion('demo'),
    notes: practiceFingerprint(imports),
    demo: await snapshot(folder),
  };
  console.log('Importing fixtures into a temporary copy of Demo', about);
  // Older plugin properties can prevent EDN import. Only repair the disposable snapshot.
  await new LogseqRoot(folder).run(['graph', 'validate', `--graph=${PRACTICE_GRAPH}`, '--fix']);
  await importTemplate(folder, imports, false);
  const imported = await verify(folder, probes);

  if (orchestrator || logseq || (hybrid !== undefined && isSearchModel(hybrid))) {
    // Limit both retrievers to the same verified fixture blocks. Never embed other Demo content.
    const missing = [...documents.keys()].find((id) => !imported.has(id));
    if (missing) throw new Error(`Missing fixture block ${missing}`);

    const visible = probes.filter((p) => p.answers.flat().every((id) => documents.has(id)));
    console.log(probes.length - visible.length, 'queries excluded for private targets');

    if (hybrid === undefined) {
      const allowed = new Set(documents.keys());
      const scores = orchestrator ? await run(folder, visible, allowed) : await logseqScores(folder, visible, allowed);
      await reportRankings(new Map([[orchestrator ? 'orchestrator' : 'logseq', scores]]), visible, about);
    } else {
      const search = await indexedWords(folder, [...documents.keys()]);
      await runHybrid(hybrid, { documents, probes: visible, search }, about);
    }
  } else {
    const results = await run(folder, probes);
    const items = Object.fromEntries(
      results.map((result, index) => [`${probes[index]?.id} ${probes[index]?.query}`, result]),
    );
    await writeSheet(`demo-${label}`, { about, isExact: true, items });
    report(results);
  }
} finally {
  await rm(folder, { recursive: true, force: true });
}
