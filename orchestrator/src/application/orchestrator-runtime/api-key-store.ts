import type { ApiKeys } from '../../http/orchestrator-http-server/types.ts';
import { API_PRESETS } from '../../providers/api-provider/index.ts';
import type { ApiKeyCheck } from '../../providers/api-key-check.ts';
import { isPlausibleApiKey } from '../../security/keychain-secrets/index.ts';
import type { Secrets } from '../../security/keychain-secrets/index.ts';

type KeyPreset = (typeof API_PRESETS)[number];

function presetFor(providerId: string): KeyPreset | undefined {
  return API_PRESETS.find((candidate) => candidate.id === providerId);
}

/** Asks the provider itself whether it knows a key. */
export type CheckProviderKey = (providerId: string, key: string) => Promise<ApiKeyCheck>;

const checkWithProvider: CheckProviderKey = async (providerId, key) =>
  (await presetFor(providerId)?.modelCatalog?.checkKey(key)) ?? 'unknown';

export type ApiKeysOptions = {
  secrets: Secrets;
  /** Makes a provider re-read its key after a change. */
  forgetCached: (providerId: string) => void;
  checkKey?: CheckProviderKey | undefined;
};

/** API keys in the system's password store. */
export function createApiKeys({ secrets, forgetCached, checkKey = checkWithProvider }: ApiKeysOptions): ApiKeys {
  return {
    list: async () =>
      Promise.all(
        API_PRESETS.map(async ({ id, label, keysPage, key }) => ({
          id,
          label,
          keysPage,
          set: await secrets.has(key),
          unencrypted: (await secrets.isUnencrypted?.(key)) === true,
        })),
      ),
    save: async (providerId, key) => {
      const preset = presetFor(providerId);
      if (!preset) return 'unknown';
      if (!isPlausibleApiKey(key)) return 'invalid';
      // Before saving, so a mistyped key never replaces one that works. Offline, it is saved unchecked.
      if ((await checkKey(providerId, key)) === 'refused') return 'refused';
      if (!secrets.set || !(await secrets.set(preset.key, key)) || !(await secrets.has(preset.key))) return 'failed';

      forgetCached(providerId);
      return 'saved';
    },
    remove: async (providerId) => {
      const preset = presetFor(providerId);
      if (!preset) return 'unknown';
      if (!(await secrets.has(preset.key))) return 'removed';
      if (!secrets.remove || !(await secrets.remove(preset.key))) return 'failed';

      forgetCached(providerId);
      return 'removed';
    },
  };
}
