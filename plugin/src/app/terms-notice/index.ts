import { TERMS_VERSION } from '../../../../core/src/contracts/terms.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { currentAcceptance, hasAcceptedCurrentTerms, readTermsRecord, saveTermsAcceptance } from './terms-record.ts';
import { TERMS_DISCLAIMER_URL, TERMS_NOTICE_DIALOG } from './terms-notice-constants.ts';
import type { TermsAcceptance, TermsNoticeOptions, TermsStorage } from './types.ts';

export type { TermsNoticeOptions, TermsStorage } from './types.ts';

const { class: CLASS, text: TEXT } = TERMS_NOTICE_DIALOG;

/** Whether the current terms were accepted before. A record that can't be read counts as no. */
export async function isTermsAccepted(storage: TermsStorage, backup?: TermsStorage): Promise<boolean> {
  const stores = backup ? [storage, backup] : [storage];
  const records = await Promise.all(stores.map((store) => readTermsRecord(store).catch(() => null)));
  const current = records
    .flatMap((record) => record?.acceptances ?? [])
    .find((entry) => entry.termsVersion === TERMS_VERSION);
  if (!current) return false;

  // Restore a missing copy without recording a new click or changing its timestamp.
  await Promise.allSettled(
    stores.map(async (store, index) => {
      const record = records[index];
      if (record && !hasAcceptedCurrentTerms(record)) await saveTermsAcceptance(store, current);
    }),
  );
  return true;
}

export async function saveTermsCopies(
  storage: TermsStorage,
  acceptance: TermsAcceptance,
  backup?: TermsStorage,
): Promise<void> {
  const stores = backup ? [storage, backup] : [storage];
  const results = await Promise.allSettled(stores.map((store) => saveTermsAcceptance(store, acceptance)));
  if (results.every((result) => result.status === 'rejected')) throw new Error('No acceptance saved');
}

function createActions(options: TermsNoticeOptions, modal: ModalDialog, onAccept: () => void): HTMLButtonElement[] {
  const signal = modal.lifecycleSignal;
  return [
    createButton(options.doc, {
      className: CLASS.secondaryButton,
      label: 'onClose' in options ? 'Close' : TEXT.remove,
      title: 'onClose' in options ? 'Hide this window' : TEXT.removeHint,
      signal,
      onClick: 'onClose' in options ? options.onClose : options.onDelete,
    }),
    createButton(options.doc, {
      className: CLASS.primaryButton,
      label: TEXT.accept,
      title: TEXT.acceptHint,
      signal,
      onClick: onAccept,
    }),
  ];
}

function watchAcceptance(options: TermsNoticeOptions, modal: ModalDialog, finish: () => void): void {
  if (options.checkOnFocus) {
    const check = options.checkOnFocus;
    options.doc.defaultView?.addEventListener(
      'focus',
      () => {
        void check()
          .then((accepted) => {
            if (accepted && !modal.lifecycleSignal.aborted) finish();
          })
          .catch(() => undefined);
      },
      { signal: modal.lifecycleSignal },
    );
  }
}

/**
 * Shows the terms and resolves once they are accepted. Only a saved acceptance counts, so if saving fails, the dialog stays open and says so.
 */
export function askForTerms(options: TermsNoticeOptions): Promise<void> {
  return new Promise((resolve) => {
    const modal = new ModalDialog({
      size: 'wide',
      document: options.doc,
      host: options.host,
      label: TEXT.label,
      title: TEXT.title,
      instanceKey: TERMS_NOTICE_DIALOG.instanceKey,
    });

    const finish = (): void => {
      modal.close();
      resolve();
    };

    watchAcceptance(options, modal, finish);

    const accept = async (): Promise<void> => {
      try {
        if ('saveAcceptance' in options) await options.saveAcceptance();
        else await saveTermsCopies(options.storage, currentAcceptance(await options.environment()), options.backup);
      } catch {
        options.onSaveFailed();
        return;
      }

      finish();
    };

    const requirement = createElement(options.doc, 'div', { className: CLASS.text, text: TEXT.requirement });
    requirement.append(
      createButton(options.doc, {
        className: CLASS.linkButton,
        label: TEXT.disclaimer,
        title: TERMS_DISCLAIMER_URL,
        signal: modal.lifecycleSignal,
        onClick: () => options.openLink(TERMS_DISCLAIMER_URL),
      }),
    );
    setChildren(modal.body, [
      ...TEXT.notice
        .split(TERMS_NOTICE_DIALOG.paragraphBreak)
        .map((text) => createElement(options.doc, 'div', { className: CLASS.text, text })),
      requirement,
    ]);
    setChildren(
      modal.actions,
      createActions(options, modal, () => void accept()),
    );
    modal.open();
  });
}
