import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Import for its effect. Deleting a chat looks through the session folders of Codex and Claude; a
 * test must never find the developer's own, so both point at an empty folder.
 */
const home = mkdtempSync(join(tmpdir(), 'lsai-provider-homes-'));
process.env.CODEX_HOME ??= join(home, 'codex');
process.env.CLAUDE_CONFIG_DIR ??= join(home, 'claude');
