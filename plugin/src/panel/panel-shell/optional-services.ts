import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { PanelDeps } from './types.ts';

/** The services a chat works without, as far as this panel's host has them. */
export function optionalServices({
  bridgeControls,
  pluginEngine,
  searchNotes,
  prepareSearch,
  showsGraph,
  dictation,
  krakenSettings,
  skills,
  mcpServers,
  projects,
}: PanelDeps) {
  return omitUndefined({
    bridgeControls,
    pluginEngine,
    searchNotes,
    prepareSearch,
    showsGraph,
    dictation,
    krakenSettings,
    skills,
    mcpServers,
    projects,
  });
}
