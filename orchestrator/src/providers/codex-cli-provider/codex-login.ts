import { isRecord } from '../../../../core/src/shared/guards.ts';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const LOGIN_FILE = 'auth.json';

/** The user's own Codex folder, never a turn's private one. */
export function codexFolder(environment: NodeJS.ProcessEnv): string {
  return environment.CODEX_HOME ?? join(homedir(), '.codex');
}

export function codexLoginFile(environment: NodeJS.ProcessEnv): string {
  return join(codexFolder(environment), LOGIN_FILE);
}

/** Tells one saved login from another without keeping it. Null when nobody is signed in through the file. */
export async function loginFingerprint(environment: NodeJS.ProcessEnv): Promise<string | null> {
  try {
    return createHash('sha256')
      .update(await readFile(codexLoginFile(environment)))
      .digest('hex');
  } catch {
    // Signed out, or the login is in the keychain. Either way it differs from any saved file.
    return null;
  }
}

// Display only. The CLI determines sign-in status. Never forward arbitrary token data.
const PLAN_NAMES = new Map(
  ['Free', 'Go', 'Plus', 'Pro', 'Team', 'Business', 'Enterprise', 'Edu'].map((name) => [name.toLowerCase(), name]),
);

export async function codexPlan(environment: NodeJS.ProcessEnv): Promise<string | undefined> {
  try {
    const login: unknown = JSON.parse(await readFile(codexLoginFile(environment), 'utf8'));
    if (!isRecord(login) || !isRecord(login.tokens) || typeof login.tokens.id_token !== 'string') return;

    const payload = login.tokens.id_token.split('.')[1];
    if (!payload) return;

    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!isRecord(claims)) return;

    const auth = claims['https://api.openai.com/auth'];
    if (isRecord(auth) && typeof auth.chatgpt_plan_type === 'string') return PLAN_NAMES.get(auth.chatgpt_plan_type);
  } catch {
    // Keychain logins and older credentials may have no readable plan.
    return undefined;
  }
}
