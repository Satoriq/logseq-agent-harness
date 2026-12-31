import type { EditorPort } from '../../contracts/plugin-contracts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index';

export type InboxDeps = {
  doc: Document;
  orchestrator: () => OrchestratorClient | null;
  editor: EditorPort;
  onWarning: (message: string) => void;
  openChat: (id: string) => void;
  /** The list changed. */
  onChange: () => void;
  closed: () => boolean;
  setClosed: (closed: boolean) => void;
};
