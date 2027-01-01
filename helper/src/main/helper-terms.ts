import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PANEL_VERSION } from '../../../plugin/src/metadata/panel-version.ts';
import {
  currentAcceptance,
  hasAcceptedCurrentTerms,
  readTermsRecord,
  saveTermsAcceptance,
} from '../../../plugin/src/app/terms-notice/terms-record.ts';
import type { TermsStorage } from '../../../plugin/src/app/terms-notice/types.ts';
import { TERMS_RECORD_FILE } from '../../../plugin/src/app/terms-notice/terms-notice-constants.ts';

// Share Logseq's FileStorage record. The renderer can neither choose a path nor supply file contents.
const directory = join(homedir(), '.logseq', 'storages', 'logseq-agent-harness');
const file = join(directory, TERMS_RECORD_FILE);
const storage: TermsStorage = {
  hasItem: () => Promise.resolve(true),
  getItem: async () =>
    readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;

      throw error;
    }),
  setItem: async (_, value) => {
    await mkdir(directory, { recursive: true });
    const temporary = `${file}.${randomUUID()}`;
    await writeFile(temporary, value, { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  },
};

export async function hasAcceptedTerms(): Promise<boolean> {
  return hasAcceptedCurrentTerms(await readTermsRecord(storage));
}

export async function acceptTerms(): Promise<void> {
  await saveTermsAcceptance(
    storage,
    currentAcceptance({
      pluginVersion: 'standalone',
      panelVersion: PANEL_VERSION,
      logseqVersion: null,
      platform: process.platform,
    }),
  );
}
