import { ORCHESTRATOR_VERSION, isOlderVersion } from '../../../core/src/contracts/orchestrator-version.ts';

export const ORCHESTRATOR_UPDATE_MESSAGE = {
  withButtons:
    'Logseq AI was updated, but the old Orchestrator is still running. Open Orchestrator service in settings and choose Restart or Reinstall when your work finishes.',
  withCommands:
    'Logseq AI was updated, but the old Orchestrator is still running. In the Logseq AI panel, open Engine and select Reinstall under Orchestrator service.',
} as const;

export type OrchestratorUpdateNoticeOptions = {
  message: string;
  /** Both are about one notice, which stays on screen until it is closed. */
  show: (message: string) => void;
  close: () => void;
};

/**
 * Updating the plugin replaces its files, but an Orchestrator that already runs keeps its old code until it is
 * reinstalled. This says so once per plugin start, and takes the notice away when the Orchestrator is new again.
 */
export class OrchestratorUpdateNotice {
  readonly #options: OrchestratorUpdateNoticeOptions;
  #wasShown = false;
  #isOpen = false;

  constructor(options: OrchestratorUpdateNoticeOptions) {
    this.#options = options;
  }

  /** `version` is the running Orchestrator's; null while that is not known, such as during a reinstall. */
  update(version: string | null): void {
    if (version === null) return;

    const isOutdated = isOlderVersion(version, ORCHESTRATOR_VERSION);

    if (isOutdated && !this.#wasShown) {
      this.#wasShown = true;
      this.#isOpen = true;
      this.#options.show(this.#options.message);
    } else if (!isOutdated) this.close();
  }

  close(): void {
    if (!this.#isOpen) return;

    this.#isOpen = false;
    this.#options.close();
  }
}
