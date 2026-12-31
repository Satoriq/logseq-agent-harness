import { isPairingSecret } from '../../../../core/src/contracts/orchestrator-pairing.ts';
import type { PairingRequest } from '../../../../core/src/contracts/orchestrator-pairing.ts';
import { bytesToHex } from '../../../../core/src/shared/hex.ts';
import { ORCHESTRATOR_SERVICE_LIMIT, ORCHESTRATOR_SERVICE_TEXT } from './orchestrator-service-constants.ts';

const BASE64_PLUS = /\+/g;
const BASE64_SLASH = /\//g;
const BASE64_PADDING = /=+$/;

/** The one-time secret that proves to the Orchestrator that this panel may write in the plugin's folder. */
export function createPairingSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ORCHESTRATOR_SERVICE_LIMIT.secretBytes));
  const secret = btoa(String.fromCharCode(...bytes))
    .replace(BASE64_PLUS, '-')
    .replace(BASE64_SLASH, '_')
    .replace(BASE64_PADDING, '');
  if (!isPairingSecret(secret)) throw new Error(ORCHESTRATOR_SERVICE_TEXT.badSecret);

  return secret;
}

/** What goes on disk: only the hash of the secret. */
export async function pairingRequestFor(secret: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const request: PairingRequest = { secretSha256: bytesToHex(new Uint8Array(hash)) };
  return JSON.stringify(request);
}
