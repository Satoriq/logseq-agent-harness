import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';

/** 'unknown': the provider could not be asked, or its answer says nothing about the key. */
export type ApiKeyCheck = 'accepted' | 'refused' | 'unknown';

/** Below the panel's own request timeout, so a silent provider never looks like a stopped Orchestrator. */
const KEY_CHECK_TIMEOUT_MS = 6_000;

/**
 * The statuses a wrong key gets where only the key can be wrong. Gemini and xAI answer 400, the others 401.
 * 403 is not one of them: a restricted key may not list models and still answer questions.
 */
export function isRefusedKeyStatus(status: number): boolean {
  return status === HTTP_STATUS.badRequest || status === HTTP_STATUS.unauthorized;
}

/** Asks a fixed, free endpoint of the provider whether it knows this key. Sends no notes and no chat text. */
export async function checkApiKey(url: string, headers: Record<string, string>): Promise<ApiKeyCheck> {
  const signal = AbortSignal.timeout(KEY_CHECK_TIMEOUT_MS);
  const response = await fetch(url, { headers, signal, redirect: 'error' }).catch(() => null);
  if (!response) return 'unknown';

  await response.body?.cancel().catch(() => undefined);
  if (response.ok) return 'accepted';

  return isRefusedKeyStatus(response.status) ? 'refused' : 'unknown';
}
