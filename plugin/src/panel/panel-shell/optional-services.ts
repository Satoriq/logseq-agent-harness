import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { PanelDeps } from './types.ts';

/** The services a chat works without, as far as this panel's host has them. */
export function optionalServices({
  orchestratorControls,
  pluginEngine,
  searchNotes,
  prepareSearch,
  showsGraph,
  dictation,
  skills,
  mcpServers,
  projects,
}: PanelDeps) {
  return omitUndefined({
    orchestratorControls,
    pluginEngine,
    searchNotes,
    prepareSearch,
    showsGraph,
    dictation,
    skills,
    mcpServers,
    projects,
  });
}
