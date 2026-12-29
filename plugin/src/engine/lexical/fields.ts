import { chainOf, isPage, type GNode } from '../../../../core/src/graph/graph-entities.ts';
import { isInsideAgentInstruction } from '../../../../core/src/projects/agent-instruction.ts';
import { matchedTerms, type BannedTerm } from '../../../../core/src/policy/banned-words.ts';
import { HIDDEN_MARK, redactRefs } from '../../../../core/src/policy/privacy-redaction.ts';
import type { GraphReadCollector } from '../../../../core/src/tools/graph-read-rendering.ts';
import { hiddenRefTargets, titleOf } from '../../../../core/src/tools/graph-read-rendering.ts';
import type { ReadToolDeps } from '../../../../core/src/tools/graph-read-contracts.ts';
import type { DocumentFields } from './bm25.ts';

type RenderOptions = { dependencies: ReadToolDeps; collector: GraphReadCollector; banned: BannedTerm[] };

/** Render each view separately, including all context, before giving a worker any text. */
export async function visibleFields(
  { dependencies, collector, banned }: RenderOptions,
  nodes: GNode[],
): Promise<DocumentFields[]> {
  const shown = (node: GNode) =>
    node.createdFromProperty === null &&
    collector.canOpen(node, chainOf(node)) &&
    !isInsideAgentInstruction([node, ...chainOf(node)]);
  const visible = nodes.filter((node) => node.uuid && !isPage(node) && shown(node));
  if (!visible.length) return [];

  const hidden = await hiddenRefTargets(dependencies, collector, visible);
  const clean = (text: string) =>
    banned.length && matchedTerms(text, banned).length ? '' : text.replaceAll(HIDDEN_MARK, '\0');
  const titles = new Map<number, string>();

  const title = (node: GNode) => {
    let text = titles.get(node.id);

    if (text === undefined) {
      text = clean(titleOf(node, hidden));
      titles.set(node.id, text);
    }

    return text;
  };

  const names = (refs: readonly { id: number; title: string }[]) => [
    ...new Set(
      refs
        .filter((ref) => !hidden.has(ref.id))
        .map((ref) => clean(redactRefs(ref.title, [...hidden.values()]).text))
        .filter(Boolean),
    ),
  ];

  const labels = (node: GNode) => {
    const tags = names(node.tags.filter((t) => !t.ident?.startsWith('logseq.class/')));
    const links = names(node.refs.filter((r) => r.isPage && !node.tags.some((t) => t.id === r.id)));
    let plain = title(node);

    for (const label of [...tags, ...links]) {
      plain = plain.replaceAll(`[[${label}]]`, ' ').replaceAll(`#${label}`, ' ');
    }

    return { body: plain, links: links.join('\0'), tags: tags.join('\0') };
  };

  const children = new Map<number, string[]>();

  for (const node of visible) {
    if (!node.parentId) continue;

    const list = children.get(node.parentId) ?? [];
    list.push(title(node));
    children.set(node.parentId, list);
  }

  return buildDocuments(visible, { shown, title, labels, children });
}

type Renderer = {
  shown: (node: GNode) => boolean;
  title: (node: GNode) => string;
  labels: (node: GNode) => { body: string; links: string; tags: string };
  children: Map<number, string[]>;
};

function buildDocuments(visible: GNode[], { shown, title, labels, children }: Renderer) {
  const documents: DocumentFields[] = [];

  for (const node of visible) {
    const body = title(node);
    if (!node.uuid || !body.replaceAll('\0', '').trim()) continue;

    const path = chainOf(node);
    const page = path.find(isPage);
    if (!page || !shown(page) || !title(page)) continue;

    const parents = path.filter((n) => !isPage(n)).map((n) => (shown(n) ? title(n) : ''));
    documents.push({
      id: node.id,
      uuid: node.uuid.toLowerCase(),
      fields: {
        ...labels(node),
        parent: parents[0] ?? '',
        grandparent: parents[1] ?? '',
        ancestors: parents.slice(2).join('\0'),
        page: title(page),
        children: (children.get(node.id) ?? []).join('\0'),
      },
    });
  }

  return documents;
}
