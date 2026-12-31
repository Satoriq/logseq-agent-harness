import { ACTIONS_BY_STATE } from '../../src/app/orchestrator-service/orchestrator-service-constants.ts';
import type {
  OrchestratorServiceAction,
  OrchestratorServiceControls,
  OrchestratorServiceSnapshot,
} from '../../src/app/orchestrator-service/types.ts';

export type OrchestratorServiceFixture = {
  controls: OrchestratorServiceControls;
  actions: string[];
  show: (change: Partial<OrchestratorServiceSnapshot>) => void;
};

/** One-click buttons that only write down what was clicked; the test ends each action with `show`. */
export function createOrchestratorServiceFixture(
  state: OrchestratorServiceSnapshot['state'],
  isLinux = false,
): OrchestratorServiceFixture {
  const listeners = new Set<(snapshot: OrchestratorServiceSnapshot) => void>();
  const actions: string[] = [];
  const actionsFor = (current: OrchestratorServiceSnapshot['state']): readonly OrchestratorServiceAction[] =>
    ACTIONS_BY_STATE[current];
  let snapshot: OrchestratorServiceSnapshot = {
    state,
    version: null,
    isOutdated: false,
    actions: actionsFor(state),
    running: null,
    error: null,
    windows: [],
  };

  const show = (change: Partial<OrchestratorServiceSnapshot>): void => {
    snapshot = { ...snapshot, ...change };
    snapshot = { ...snapshot, actions: change.actions ?? actionsFor(snapshot.state) };
    for (const listener of listeners) listener(snapshot);
  };

  const controls: OrchestratorServiceControls = {
    get snapshot() {
      return snapshot;
    },
    setupCommand: isLinux
      ? { platform: 'linux', terminal: 'Terminal', text: "bash '/plugin/scripts/install-linux.sh'" }
      : { platform: 'macos', terminal: 'Terminal', text: "bash '/plugin/scripts/install-macos.sh'" },
    subscribe: (listener) => {
      listeners.add(listener);
      listener(snapshot);
      return () => listeners.delete(listener);
    },
    refresh: async () => undefined,
    run: async (action) => {
      actions.push(action);
      show({ running: action, error: null });
    },
    useWindow: async (id) => {
      actions.push(`window ${id}`);
      show({ running: 'take', error: null });
    },
    cancel: () => show({ running: null }),
  };
  return { controls, actions, show };
}
