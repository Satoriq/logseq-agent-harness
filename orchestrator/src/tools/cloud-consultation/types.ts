import type { Settings } from '../../configuration/orchestrator-settings/index.ts';
import type { Provider } from '../../providers/provider-types.ts';

export type Consultant = { provider: Provider; model: string; label: string };
export type ConsultOptions = { settings: Settings; providers: () => Provider[] };
