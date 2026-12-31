import type {
  ConnectedAppId,
  ConnectedAppRequest,
  ConnectedAppsReply,
} from '../../../core/src/contracts/connected-apps';
import { ConnectedAppsCard } from '../../src/settings/connected-apps-card/index';

export type ConnectedAppsFixture = {
  requests: { id: ConnectedAppId; request: ConnectedAppRequest }[];
  links: string[];
  /** What the next answers say. An Error makes the Orchestrator refuse. */
  reply: ConnectedAppsReply | Error;
  /** Holds the answer to a click until the test lets it go. */
  release: () => void;
};

const START: ConnectedAppsReply = {
  graph: 'Demo',
  apps: [
    { id: 'claude-desktop', isInstalled: true, connections: [] },
    { id: 'codex', isInstalled: false, connections: [] },
    { id: 'chatgpt', isInstalled: true, connections: [] },
  ],
  tunnel: {
    ...{ state: 'off', hasProgram: false, hasKey: false, isKeyUnencrypted: false, tunnelId: null },
    download: { version: '0.0.23', bytes: 28_528_822 },
  },
};

/** The connected apps card over answers that the test sets. */
export function openConnectedAppsCard(hasOrchestrator: boolean): ConnectedAppsFixture {
  const fixture: ConnectedAppsFixture = { requests: [], links: [], reply: START, release: () => undefined };

  const answer = async (): Promise<ConnectedAppsReply> => {
    if (fixture.reply instanceof Error) throw fixture.reply;
    return fixture.reply;
  };

  const client = {
    list: answer,
    change: async (id: ConnectedAppId, request: ConnectedAppRequest) => {
      fixture.requests.push({ id, request });
      await new Promise<void>((resolve) => (fixture.release = resolve));
      return answer();
    },
  };

  const card = new ConnectedAppsCard({
    doc: document,
    client: () => (hasOrchestrator ? client : null),
    openLink: (url) => fixture.links.push(url),
  });
  card.root.dataset.fixture = 'connected-apps-card';
  document.querySelector('[data-fixture="connected-apps-card"]')?.remove();
  document.body.append(card.root);
  return fixture;
}
