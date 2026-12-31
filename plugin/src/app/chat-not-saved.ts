import { labels } from './unsaved-chat-constants.ts';
import { createButton } from '../shared/dom/buttons.ts';
import { createElement } from '../shared/dom/element.ts';
import { ORCHESTRATOR_WARNING_MS } from './plugin-entry-constants.ts';
import type { ORCHESTRATOR_EVENT, OrchestratorEventPayloads } from '../../../core/src/contracts/orchestrator-events.ts';

type ChatNotSaved = OrchestratorEventPayloads[typeof ORCHESTRATOR_EVENT.chatNotSaved];

function unsavedSubject({ count, title }: ChatNotSaved): string {
  if (count > 1) return `${count} chats were`;

  return title === undefined ? 'A chat was' : `The chat "${title}" was`;
}

function removedCopies({ count, removed }: ChatNotSaved): string {
  if (removed === 0) return '';
  if (count === 1) return ' Its earlier saved copy was deleted.';

  return ` Earlier saved copies deleted: ${removed}.`;
}

/** Never names the banned word: the message stands on the screen. */
export function chatNotSavedMessage(event: ChatNotSaved): string {
  return `Logseq AI · ${unsavedSubject(event)} not saved in Logseq because of a banned word.${removedCopies(event)} The panel still has it.`;
}

type SaveTarget = NonNullable<ChatNotSaved['chats']>[number];
type WarningOptions = {
  message: string;
  chats: SaveTarget[];
  signal: AbortSignal;
  review: (chat: SaveTarget) => Promise<number>;
};

/** The panel may be closed. Keep each action attached to the chat that raised the warning. */
export function showUnsavedChats(doc: Document, { message, chats, signal, review }: WarningOptions): void {
  if (signal.aborted) return;

  const stackClass = labels.stack;
  const stack =
    doc.querySelector<HTMLElement>(`.${stackClass}`) ?? createElement(doc, 'div', { className: stackClass });
  const notice = createElement(doc, 'div', {
    className: labels.notice,
    attributes: { role: 'region', 'aria-label': 'Chat not saved' },
    children: [createElement(doc, 'div', { text: message, attributes: { role: 'alert' } })],
  });
  const lifetime = noticeLifetime(notice, stack, signal);
  const { expire } = lifetime;
  attachActions(notice, chats, { review, lifetime });
  stack.append(notice);
  if (!stack.isConnected) doc.body.append(stack);

  expire();
}

function noticeLifetime(notice: HTMLElement, stack: HTMLElement, signal: AbortSignal) {
  let timer: ReturnType<typeof setTimeout>;
  let pending = false;

  const dismiss = () => {
    clearTimeout(timer);
    signal.removeEventListener('abort', dismiss);
    notice.remove();
    if (!stack.childElementCount) stack.remove();
  };

  const expire = () => {
    clearTimeout(timer);

    if (notice.isConnected && !pending && !notice.matches(':hover, :focus-within')) {
      timer = setTimeout(dismiss, ORCHESTRATOR_WARNING_MS);
    }
  };

  signal.addEventListener('abort', dismiss, { once: true });
  notice.addEventListener('mouseenter', () => clearTimeout(timer));
  notice.addEventListener('mouseleave', expire);
  notice.addEventListener('focusin', () => clearTimeout(timer));
  notice.addEventListener('focusout', () => queueMicrotask(expire));

  return {
    dismiss,
    expire,
    busy: () => pending,
    setBusy(value: boolean) {
      pending = value;
      if (value) clearTimeout(timer);
    },
  };
}

function attachActions(
  notice: HTMLElement,
  chats: SaveTarget[],
  { review, lifetime }: { review: WarningOptions['review']; lifetime: ReturnType<typeof noticeLifetime> },
) {
  const doc = notice.ownerDocument;
  const { dismiss, expire } = lifetime;
  const actions = createElement(doc, 'div', { className: labels.actions });
  const status = createElement(doc, 'div', { attributes: { role: 'status' } });
  const picker = chatPicker(notice, chats);

  const remaining = [...chats];
  const save = createButton(doc, {
    className: labels.saveClass,
    label: labels.save,
    title: labels.review,
    onClick: () => void startReview(),
  });

  async function startReview() {
    const index = Math.max(0, picker.selectedIndex);
    const chat = remaining[index];
    if (lifetime.busy() || !chat) return;

    lifetime.setBusy(true);
    picker.disabled = save.disabled = true;
    status.textContent = labels.opening;

    try {
      const count = await review(chat);
      remaining.splice(index, 1);
      picker.remove(index);

      if (count && !remaining.length) {
        dismiss();
        return;
      }

      status.textContent = count ? 'Review the save in the chat.' : 'Nothing new to save.';
      save.hidden = !remaining.length;
      picker.hidden = !remaining.length;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Could not open save review. Try again.';
    } finally {
      lifetime.setBusy(false);
      picker.disabled = save.disabled = false;
      if (notice.isConnected) expire();
    }
  }

  actions.append(createButton(doc, { className: labels.dismissClass, label: labels.dismiss, onClick: dismiss }), save);
  notice.append(status, actions);
}

function chatPicker(notice: HTMLElement, chats: SaveTarget[]) {
  const doc = notice.ownerDocument;
  const picker = createElement(doc, 'select', { attributes: { 'aria-label': 'Chat to save' } });

  if (chats.length > 1) {
    chats.forEach((chat, index) =>
      picker.append(createElement(doc, 'option', { text: chat.title ?? `Chat ${index + 1}` })),
    );
    notice.append(picker);
  }

  return picker;
}
