/**
 * The Orchestrator in this checkout or plugin folder. The panel has it built in, so it can tell when an older Orchestrator
 * is still running after a plugin update. Bump with Orchestrator changes.
 */
export const ORCHESTRATOR_VERSION = '0.28.262';

/** Compares the numbers, so 0.28.9 is older than 0.28.10. */
export function isOlderVersion(version: string, than: string): boolean {
  return version.localeCompare(than, 'en', { numeric: true }) < 0;
}
