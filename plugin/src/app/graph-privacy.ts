import { updatePluginPrivacySnapshotForGraph } from '../engine/privacy-store/index.ts';
import type { PluginPrivacySnapshot, PluginPrivacySnapshotUpdater } from '../engine/privacy-store/index.ts';
import type { NativePrivacySettingsOptions } from '../settings/native-privacy-settings/index.ts';
import { log } from '../shared/logger.ts';
import { orchestratorGraphName, syncOrchestratorPrivacy } from './orchestrator-privacy-sync.ts';
import {
  activeGraphFolder,
  activeGraphName,
  orchestratorWindow,
  currentOrchestratorClient,
  loadPrivacySnapshot,
} from './logseq-host.ts';

type GraphPrivacyOptions = {
  /** Runs a change only while no browser-local reply can hold the older rules. */
  applyWhenIdle: (write: () => Promise<PluginPrivacySnapshot>) => Promise<PluginPrivacySnapshot>;
  /** What was built with the older rules must go. */
  onChanged: () => void;
};

/** Each graph's privacy lists: saved by the plugin, enforced by both engines. */
export class GraphPrivacy {
  readonly #options: GraphPrivacyOptions;

  constructor(options: GraphPrivacyOptions) {
    this.#options = options;
    // Also repairs a sync that failed because Logseq was too slow to confirm the graph: the window asks again regularly.
    orchestratorWindow.onListsNeeded(() => this.syncQuietly());
  }

  /**
   * The Orchestrator enforces the panel's lists, so it gets them before any note
   * can reach an Orchestrator model. Throws when it can't take them: the caller must
   * stop. Without an Orchestrator or an open graph there is nothing to protect.
   */
  readonly syncToOrchestrator = async (): Promise<void> => {
    const orchestrator = currentOrchestratorClient();
    const graph = await activeGraphName();
    if (!orchestrator || !graph) return;

    await syncOrchestratorPrivacy({
      orchestrator,
      openGraph: async () => orchestrator.selectGraph(orchestratorGraphName(graph), await activeGraphFolder()),
      graph,
      load: loadPrivacySnapshot,
      update: (name, update) => this.#save(name, update),
    });
    if ((await activeGraphName()) !== graph) throw new Error('Logseq switched graphs. Please retry.');
  };

  readonly prepareSave = async (): Promise<string> => {
    const graph = await activeGraphName();
    if (!graph) throw new Error('Open a Logseq database before saving this chat.');

    await this.syncToOrchestrator();
    if ((await activeGraphName()) !== graph) throw new Error('Logseq switched graphs. Please retry.');

    return orchestratorGraphName(graph);
  };

  syncQuietly(): void {
    void this.syncToOrchestrator().catch((error) =>
      log.warn(
        'could not send the privacy lists to the Orchestrator; it gets them before the next Orchestrator chat',
        error,
      ),
    );
  }

  settingsOptions(): NativePrivacySettingsOptions {
    return {
      activeGraph: activeGraphName,
      loadPolicy: async (graph) => {
        if ((await activeGraphName()) !== graph) {
          throw new Error('The active graph changed. Reopen Settings to view its privacy policy.');
        }

        return loadPrivacySnapshot(graph);
      },
      updatePolicy: async (graph, update) => {
        const saved = await this.#save(graph, update);
        this.syncQuietly();
        return saved;
      },
    };
  }

  #save(graph: string, update: PluginPrivacySnapshotUpdater): Promise<PluginPrivacySnapshot> {
    return this.#options.applyWhenIdle(async () => {
      if ((await activeGraphName()) !== graph) {
        throw new Error('The active graph changed. Reopen Settings before changing its privacy policy.');
      }

      const saved = await updatePluginPrivacySnapshotForGraph(logseq.FileStorage, graph, update);
      this.#options.onChanged();
      return saved;
    });
  }
}
