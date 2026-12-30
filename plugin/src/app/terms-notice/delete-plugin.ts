import { isRecord } from '../../../../core/src/shared/guards.ts';

/**
 * Uninstalls this plugin the way Logseq's own Plugins page does (2.0.4: `LSPluginCore.unregister`). Logseq deletes
 * the files of a Marketplace install, and only forgets a folder that was loaded unpacked. It is not in the plugin
 * API, so false means this Logseq has no such call.
 */
export async function deletePlugin(logseqWindow: unknown, pluginId: string): Promise<boolean> {
  const core = isRecord(logseqWindow) ? logseqWindow.LSPluginCore : undefined;
  if (!isRecord(core) || typeof core.unregister !== 'function') return false;

  await (core as { unregister: (id: string) => Promise<void> }).unregister(pluginId);
  return true;
}
