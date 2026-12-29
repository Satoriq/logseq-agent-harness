import { EXCLUDED_NOTE_PAGES, PANEL_ONLY_PAGES } from '../../../../core/src/contracts/chat-memory.ts';
import { chainOf, isPage, pageParentsOf, type GNode } from '../../../../core/src/graph/graph-entities.ts';
import { compileBannedTerms } from '../../../../core/src/policy/banned-words.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import { GraphReadCollector } from '../../../../core/src/tools/graph-read-rendering.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import { policyFromPluginPrivacySnapshot, type PluginPrivacySnapshot } from '../privacy-store/index.ts';
import { visibleFields } from './fields.ts';
import { weightsOf, type Operation, type Reply, type WordHit } from './bm25.ts';

const PAGE_BATCH = 4;
const YIELD_INTERVAL = 32;
const PERCENT = 100;
const EDIT_DELAY = 5000;
type Lookup = {
  include?: string[];
  query: string;
  locality: Locality;
  limit: number;
  graph: string;
  policyKey: string;
  offset?: number;
};
type Source = {
  reader: SdkGraphPort;
  snapshot: PluginPrivacySnapshot;
  current: () => Promise<boolean>;
};
export type Status = { state: 'building' | 'ready' | 'failed' | 'idle'; progress: number };
type Options = { open: () => Promise<Source | null>; status: (status: Status) => void; weights: () => unknown };
const views = ['local', 'cloud'] as const;
const withheldPages = [...EXCLUDED_NOTE_PAGES, ...PANEL_ONLY_PAGES];

class View {
  readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  readonly pending = new Map<number, (hits: WordHit[] | null) => void>();
  serial = 0;
  constructor(fail: () => void) {
    this.worker.onerror = fail;
    this.worker.onmessageerror = fail;

    this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      this.pending.get(data.serial)?.(data.hits);
      this.pending.delete(data.serial);
    };
  }
  send(message: Operation): Promise<WordHit[] | null> {
    const serial = ++this.serial;
    return new Promise((resolve) => {
      this.pending.set(serial, resolve);
      this.worker.postMessage({ ...message, serial });
    });
  }
  stop() {
    this.worker.terminate();
    for (const resolve of this.pending.values()) resolve(null);
    this.pending.clear();
  }
}

// Graph bookkeeping holds identifiers only. It never participates in either view's scoring.
function ownerOf(nodes: GNode[]) {
  return nodes[0] && chainOf(nodes[0]).find(isPage);
}

class Build {
  readonly views = new Map<Locality, View>();
  readonly dirty = new Set<string>();
  readonly owners = new Map<string, number>();
  readonly pages = new Map<number, string[]>();
  readonly members = new Map<number, Float64Array>();
  readonly dependants = new Map<number, Set<number>>();
  readonly dependencies = new Map<number, Set<number>>();
  readonly policy;
  readonly banned;
  ready = false;
  busy = true;
  stopped = false;
  constructor(readonlySource: Source, fail: () => void) {
    this.source = readonlySource;
    this.policy = policyFromPluginPrivacySnapshot(readonlySource.snapshot);
    this.banned = compileBannedTerms(readonlySource.snapshot.bannedWords);

    try {
      for (const key of views) this.views.set(key, new View(fail));
    } catch (error) {
      this.stop();
      throw error;
    }
  }
  readonly source: Source;
  stop() {
    this.stopped = true;
    for (const view of this.views.values()) view.stop();
  }
  untrack(page: number) {
    for (const id of this.dependencies.get(page) ?? []) {
      const pages = this.dependants.get(id);
      pages?.delete(page);
      if (!pages?.size) this.dependants.delete(id);
    }

    for (const uuid of this.pages.get(page) ?? []) if (this.owners.get(uuid) === page) this.owners.delete(uuid);
  }
  track(page: number, nodes: GNode[]) {
    this.untrack(page);
    const dependencies = new Set<number>();
    const uuids: string[] = [];

    const track = (node: GNode) => {
      if (node.uuid) {
        const uuid = node.uuid.toLowerCase();
        uuids.push(uuid);
        this.owners.set(uuid, page);
      }

      for (const ref of [
        ...node.refs,
        ...node.tags,
        ...(node.sources ?? []),
        ...node.properties.flatMap((p) => p.values.flatMap((v) => [v.target, ...v.refs])),
      ]) {
        if (ref) dependencies.add(ref.id);
      }

      for (const tag of node.tags) for (const parent of tag.above ?? []) dependencies.add(parent.id);
    };

    for (const node of nodes) track(node);
    const owner = ownerOf(nodes);

    if (owner) {
      track(owner);
      for (const ancestor of pageParentsOf(owner)) dependencies.add(ancestor.id);
    }

    this.pages.set(page, uuids);
    this.members.set(
      page,
      Float64Array.from(nodes, (node) => node.id),
    );
    this.dependencies.set(page, dependencies);

    for (const id of dependencies) {
      const pages = this.dependants.get(id) ?? new Set<number>();
      pages.add(page);
      this.dependants.set(id, pages);
    }
  }
  async page(page: number) {
    const { reader } = this.source;
    if (this.stopped) return;

    const nodes = await reader.pageBlocksWithChains(page);
    if (this.stopped) return;

    this.track(page, nodes);
    // Keep special pages separately selectable. Other pages cannot inherit their names through links.
    const title = ownerOf(nodes)?.title.toLowerCase();
    const special = withheldPages.find((name) => name.toLowerCase() === title) ?? '';
    const excluded = withheldPages.filter((name) => name !== special);

    for (const locality of views) {
      const collector = new GraphReadCollector(this.policy, locality, { withheldPages: excluded });
      const documents = await visibleFields(
        { dependencies: { reader, policy: this.policy, ensureGraph: async () => {} }, collector, banned: this.banned },
        nodes,
      );
      if (this.stopped) return;

      await this.views.get(locality)?.send({ page, documents, special });
    }
  }
  publish() {
    this.busy = false;
    this.ready = true;
  }
  async changes(): Promise<Set<number> | null> {
    const uuids = [...this.dirty];
    this.dirty.clear();
    const { reader } = this.source;
    reader.dropPropertyCache();
    const nodes = await reader.byUuids(uuids);
    const remaining = new Set(nodes.map((n) => n.uuid?.toLowerCase()));
    const affected = new Set<number>();

    // Old page membership also covers removed blocks and the source of a move.
    for (const uuid of uuids) {
      const old = this.owners.get(uuid);
      if (old !== undefined) affected.add(old);
      else if (!remaining.has(uuid)) return null;
    }

    const queue: number[] = [];

    for (const node of nodes) {
      if (node.ident || (node.pageId === null && !isPage(node))) return null;

      affected.add(node.pageId ?? node.id);
      queue.push(node.id);
    }

    return this.expand(affected, queue);
  }
  enqueue(page: number, queue: number[]) {
    queue.push(page);
    for (const id of this.members.get(page) ?? []) queue.push(id);
  }
  expand(affected: Set<number>, queue: number[]) {
    for (const page of affected) {
      this.enqueue(page, queue);
    }

    const seen = new Set<number>();

    while (queue.length) {
      const id = queue.pop();
      if (id === undefined || seen.has(id)) continue;

      seen.add(id);

      for (const page of this.dependants.get(id) ?? []) {
        if (affected.has(page)) continue;

        affected.add(page);
        this.enqueue(page, queue);
      }
    }

    return affected;
  }
}

export class LexicalService {
  #build?: Build;
  #options?: Options;
  #generation = 0;
  #epoch = 0;
  #timer?: ReturnType<typeof setTimeout>;
  #openingChanges = new Set<string>();
  get epoch() {
    return this.#epoch;
  }
  start(options: Options) {
    this.#options = options;
    this.restart();
  }
  stop() {
    clearTimeout(this.#timer);
    this.#generation++;
    this.#epoch++;
    this.#build?.stop();
    this.#build = undefined;
    this.#openingChanges.clear();
    this.#options?.status({ state: 'idle', progress: 0 });
  }
  restart() {
    this.stop();
    const generation = this.#generation;
    void this.#open(generation).catch(() => this.#fail(generation));
  }
  #fail(generation: number) {
    if (this.#generation !== generation) return;

    this.stop();
    this.#options?.status({ state: 'failed', progress: 0 });
  }
  async #open(generation: number) {
    const options = this.#options;
    if (!options) return;

    const source = await options.open();
    if (!source || generation !== this.#generation) return;

    const build = new Build(source, () => this.#fail(generation));
    this.#build = build;
    for (const uuid of this.#openingChanges) build.dirty.add(uuid);
    this.#openingChanges.clear();
    options.status({ state: 'building', progress: 0 });
    const pages = await source.reader.indexPageIdsComplete();

    for (let i = 0; i < pages.length; i += PAGE_BATCH) {
      if (build.stopped) return;

      await Promise.all(pages.slice(i, i + PAGE_BATCH).map((page) => build.page(page)));
      if (build.stopped) return;

      options.status({
        state: 'building',
        progress: Math.min(PERCENT - 1, Math.floor((PERCENT * (i + PAGE_BATCH)) / pages.length)),
      });
      if (i % YIELD_INTERVAL === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }

    await this.#publish(build);
  }
  async #publish(build: Build) {
    while (!build.stopped) {
      if (!(await build.source.current())) {
        if (!build.stopped) this.restart();

        return;
      }

      if (build.stopped) return;

      if (!build.dirty.size) {
        build.publish();
        this.#options?.status({ state: 'ready', progress: 100 });
        return;
      }

      const pages = await build.changes();
      if (build.stopped) return;

      if (!pages) {
        this.restart();
        return;
      }

      for (const page of pages) await build.page(page);
    }
  }
  changed(uuids: string[]) {
    this.#epoch++;
    const build = this.#build;

    if (!uuids.length) {
      this.restart();
      return;
    }

    for (const uuid of uuids) (build?.dirty ?? this.#openingChanges).add(uuid.toLowerCase());
    if (!build) return;

    // Quarantine immediately, even when the edit looks harmless. Only reconstruction waits.
    build.ready = false;
    if (build.busy) return;

    clearTimeout(this.#timer);
    const generation = this.#generation;
    this.#timer = setTimeout(() => {
      build.busy = true;
      void this.#publish(build).catch(() => this.#fail(generation));
    }, EDIT_DELAY);
  }
  #accept(build: Build, policyKey: string) {
    return !build.stopped && build.ready && policyKey === build.policy.lexicalKey(build.source.snapshot.bannedWords);
  }
  #restartCurrent(build: Build) {
    if (!build.stopped) this.restart();
  }
  #weights() {
    return weightsOf(this.#options?.weights());
  }
  async search({ query, locality, limit, graph, policyKey, offset = 0, include }: Lookup): Promise<WordHit[] | null> {
    const build = this.#build;
    const epoch = this.epoch;
    if (!build?.ready) return null;

    const view = build.views.get(locality);
    if (!view || graph !== build.source.reader.graph) return null;

    try {
      if (!(await build.source.current())) {
        this.#restartCurrent(build);
        return null;
      }

      if (!this.#accept(build, policyKey)) return null;

      const hits = await view.send({ query, limit, offset, include, weights: this.#weights() });
      return epoch === this.epoch ? hits : null;
    } catch {
      return null;
    }
  }
}
export const lexical = new LexicalService();
