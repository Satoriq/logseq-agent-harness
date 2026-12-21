import { bridgeGraphName } from './bridge-privacy-sync.ts';
import { activeGraphName, currentBridgeClient } from './logseq-host.ts';
import { logseqEditor } from './logseq-editor-port.ts';

const REFRESH_MS = 10_000;

/** Keep only a short-lived set of page IDs for the standalone app, even with the panel closed. */
export function shareOpenPages(doc: Document, signal: AbortSignal, installed: () => boolean): void {
  let generation = 0;

  const publish = async () => {
    if (signal.aborted || !installed()) return;

    const current = ++generation;
    const bridge = currentBridgeClient();
    const graph = await activeGraphName();
    if (!bridge || !graph) return;

    const [page, sidebar] = await Promise.all([logseqEditor.currentPage(), logseqEditor.rightSidebarPages()]);
    if ((await activeGraphName()) !== graph || generation !== current || signal.aborted) return;

    await bridge.publishPages(bridgeGraphName(graph), {
      main: page?.uuid ?? null,
      sidebar: sidebar.map(({ uuid, collapsed }) => ({ uuid, collapsed })),
    });
  };

  const refresh = () => void publish().catch(() => undefined);
  const timer = setInterval(refresh, REFRESH_MS);
  signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  doc.defaultView?.addEventListener('blur', refresh, { signal });
  logseq.App.onRouteChanged(refresh);
  refresh();
}
