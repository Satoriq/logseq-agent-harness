import { desktopQuote } from '../../../../core/src/shared/desktop-entry.ts';
import { ORCHESTRATOR_SERVICE_LIMIT, ORCHESTRATOR_SERVICE_TEXT } from './orchestrator-service-constants.ts';
import { fileExists, readDesktopFile } from './desktop-api.ts';
import type { DesktopApi } from './desktop-api.ts';

const SCHEME = 'logseq-ai-setup';
const ENTRY_NAME = `${SCHEME}.desktop`;
const APPLICATIONS_FOLDER = '.local/share/applications';
/** GNOME looks for a link's program only in lists such as these two. KDE reads the entry itself. */
const ASSOCIATION_FILES = ['mimeapps.list', 'defaults.list'] as const;

/** `lib.sh` removes a list only when it has exactly this text. */
export const SETUP_LINK_ASSOCIATION = `[Default Applications]\nx-scheme-handler/${SCHEME}=${ENTRY_NAME}\n`;

/** The link itself goes nowhere: which script runs is fixed here, whoever opens the link. */
export function setupLinkEntry(script: string, terminal = false): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Logseq AI setup',
    `Exec=/usr/bin/env bash ${desktopQuote(script)}${terminal ? ' --terminal' : ''}`,
    `Terminal=${terminal}`,
    'NoDisplay=true',
    `MimeType=x-scheme-handler/${SCHEME};`,
    '',
  ].join('\n');
}

export type LinuxSetupLinkOptions = {
  api: DesktopApi;
  /** Null where Logseq does not say where it is. */
  home: string | null;
  openLink: (url: string) => void;
  wait: (durationMs: number) => Promise<void>;
};

/**
 * Linux shows a script in a text editor instead of running it, but it starts the program registered for a link.
 * So the panel registers the script for a link of its own and opens that; Logseq asks the user first. The script
 * removes both files when it starts.
 */
export async function openWithSetupLink(
  script: string,
  options: LinuxSetupLinkOptions,
  terminal = false,
): Promise<void> {
  const { api, home, openLink, wait } = options;
  if (home === null) throw new Error(ORCHESTRATOR_SERVICE_TEXT.appNotOpened);

  const folder = `${home}/${APPLICATIONS_FOLDER}`;
  if (!(await fileExists(api, folder))) await api.doAction(['mkdir-recur', folder]);

  const write = (name: string, text: string): void =>
    api.writeFileBytes(`${home}/${APPLICATIONS_FOLDER}/${name}`, new TextEncoder().encode(text));
  const entry = `${folder}/${ENTRY_NAME}`;

  if (await fileExists(api, entry)) {
    const previous = await readDesktopFile(api, entry);

    if (
      typeof previous !== 'string' ||
      !previous.startsWith('[Desktop Entry]\nType=Application\nName=Logseq AI setup\nExec=/usr/bin/env bash ')
    ) {
      throw new Error(ORCHESTRATOR_SERVICE_TEXT.appNotOpened);
    }
  }

  write(ENTRY_NAME, setupLinkEntry(script, terminal));

  // A list that exists holds the user's own choices, so it stays as it is.
  for (const name of ASSOCIATION_FILES) {
    const path = `${folder}/${name}`;

    if (await fileExists(api, path)) {
      if ((await readDesktopFile(api, path)) === SETUP_LINK_ASSOCIATION) break;

      continue;
    }

    write(name, SETUP_LINK_ASSOCIATION);
    break;
  }

  await wait(ORCHESTRATOR_SERVICE_LIMIT.linkDelayMs);
  openLink(`${SCHEME}://open`);
}
