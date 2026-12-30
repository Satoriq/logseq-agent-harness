import { TERMS_VERSION } from '../../../../core/src/contracts/terms.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren, updateElement } from '../../shared/dom/element.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { hasAcceptedCurrentTerms, readTermsRecord, saveTermsAcceptance } from './terms-record.ts';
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

async function acceptanceNow(options: TermsNoticeOptions): Promise<TermsAcceptance> {
  return {
    termsVersion: TERMS_VERSION,
    noticeText: TEXT.notice,
    disclaimerUrl: TERMS_DISCLAIMER_URL,
    acceptedAt: new Date().toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(await options.environment()),
  };
}

/** The first press asks, the second one deletes. */
function createDeleteButton(options: TermsNoticeOptions, signal: AbortSignal): HTMLButtonElement {
  let isConfirming = false;
  const button = createButton(options.doc, {
    className: CLASS.secondaryButton,
    label: TEXT.remove,
    title: TEXT.removeHint,
    signal,
    onClick: () => {
      if (isConfirming) options.onDelete();

      isConfirming = true;
      updateElement(button, { text: TEXT.removeConfirm });
    },
  });
  return button;
}

function createActions(options: TermsNoticeOptions, modal: ModalDialog, onAccept: () => void): HTMLButtonElement[] {
  const signal = modal.lifecycleSignal;
  return [
    createDeleteButton(options, signal),
    createButton(options.doc, {
      className: CLASS.primaryButton,
      label: TEXT.accept,
      title: TEXT.acceptHint,
      signal,
      onClick: onAccept,
    }),
  ];
}

/**
 * Shows the terms and resolves once they are accepted. The dialog can't be dismissed: the user accepts or deletes
 * the plugin. Only a saved acceptance counts, so if saving fails, the dialog stays open and says so.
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

    const accept = async (): Promise<void> => {
      try {
        await saveTermsCopies(options.storage, await acceptanceNow(options), options.backup);
      } catch {
        options.onSaveFailed();
        return;
      }

      modal.close();
      resolve();
    };

    setChildren(modal.body, [
      ...TEXT.notice
        .split(TERMS_NOTICE_DIALOG.paragraphBreak)
        .map((text) => createElement(options.doc, 'div', { className: CLASS.text, text })),
      createButton(options.doc, {
        className: CLASS.linkButton,
        label: TEXT.disclaimer,
        title: TERMS_DISCLAIMER_URL,
        signal: modal.lifecycleSignal,
        onClick: () => options.openLink(TERMS_DISCLAIMER_URL),
      }),
    ]);
    setChildren(
      modal.actions,
      createActions(options, modal, () => void accept()),
    );
    modal.open();
  });
}
