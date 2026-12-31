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
  const stackClass = 'lsai-unsaved-stack';
  const stack =
    doc.querySelector<HTMLElement>(`.${stackClass}`) ?? createElement(doc, 'div', { className: stackClass });
  const notice = createElement(doc, 'div', {
    className: 'lsai-unsaved-chat',
    attributes: { role: 'region', 'aria-label': 'Chat not saved' },
    children: [createElement(doc, 'div', { text: message, attributes: { role: 'alert' } })],
  });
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
    if (notice.isConnected && !pending && !notice.matches(':hover, :focus-within'))
      timer = setTimeout(dismiss, ORCHESTRATOR_WARNING_MS);
  };
  signal.addEventListener('abort', dismiss, { once: true });
  notice.addEventListener('mouseenter', () => clearTimeout(timer));
  notice.addEventListener('mouseleave', expire);
  notice.addEventListener('focusin', () => clearTimeout(timer));
  notice.addEventListener('focusout', () => queueMicrotask(expire));

  const actions = createElement(doc, 'div', { className: 'lsai-unsaved-actions' });
  const status = createElement(doc, 'div', { attributes: { role: 'status' } });
  const picker = doc.createElement('select');
  picker.setAttribute('aria-label', 'Chat to save');
  if (chats.length > 1) {
    chats.forEach((chat, index) =>
      picker.append(createElement(doc, 'option', { text: chat.title ?? `Chat ${index + 1}` })),
    );
    notice.append(picker);
  }
  const remaining = [...chats];
  const save = createButton(doc, {
    className: 'lsai-save-anyway',
    label: 'Save anyway',
    title: 'Review saving this chat to a Logseq page, including the banned word',
    onClick: () => void startReview(),
  });
  async function startReview() {
    const index = Math.max(0, picker.selectedIndex);
    const chat = remaining[index];
    if (pending || !chat) return;
    pending = picker.disabled = save.disabled = true;
    clearTimeout(timer);
    status.textContent = 'Opening save review…';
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
      pending = picker.disabled = save.disabled = false;
      if (notice.isConnected) expire();
    }
  }
  actions.append(createButton(doc, { className: 'lsai-unsaved-dismiss', label: 'Dismiss', onClick: dismiss }), save);
  notice.append(status, actions);
  stack.append(notice);
  if (!stack.isConnected) doc.body.append(stack);
  expire();
}
