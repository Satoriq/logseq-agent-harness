import type { PluginEngineChatClient } from '../app/plugin-engine-chat-client';
import type { OrchestratorServiceControls } from '../app/orchestrator-service/types';
import type { OrchestratorClient } from '../transport/orchestrator-client/index';
export type EngineControlOptions = {
  doc: Document;
  host: HTMLElement;
  current: string;
  nativeQwen?: PluginEngineChatClient;
  nativeModel?: string;
  nativeModelLabel?: string;
  orchestrator: OrchestratorClient | null;
  /** The Orchestrator's one-click buttons; without them its row only restarts it. */
  service?: OrchestratorServiceControls | undefined;
  /** Reloads the Model menu after the Orchestrator starts running a different program. */
  onProvidersChanged?: () => void;
};
