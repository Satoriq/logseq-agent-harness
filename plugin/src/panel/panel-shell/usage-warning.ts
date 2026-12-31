import { recordWarning } from '../../shared/warning-log/index.ts';
import type { ChatView } from '../../chat/chat-view/index.ts';
import { usageText } from '../../shared/usage-summary/index.ts';
import type { Usage } from '../../shared/usage-summary/index.ts';

const PERCENT_SCALE = 100;
const WARNING_STEP = 5;
const CRITICAL_PERCENT = 95;

/** Group repetitive diagnostic events independently of user dismissals. */
const USAGE_WARNING_STEPS = 20;

function warningKey({ status, window, used = 0 }: Usage): string {
  return `${status} ${window ?? ''} ${Math.floor((used ?? 0) * USAGE_WARNING_STEPS)}`;
}

const percent = (usage: Usage) => Math.round((usage.used ?? 0) * PERCENT_SCALE);

/** Use the displayed percentage, not a rounded-down bucket. A new quota period starts fresh. */
export function staysDismissed(closed: Usage | undefined, usage: Usage): boolean {
  if (!closed || closed.status !== usage.status || closed.window !== usage.window) return false;
  if (closed.resetsAt && usage.resetsAt && closed.resetsAt !== usage.resetsAt) return false;

  const before = percent(closed);
  const now = percent(usage);
  return now < before + WARNING_STEP && !(before < CRITICAL_PERCENT && now >= CRITICAL_PERCENT);
}

/** Your plan's limit: above the box, in every tab, rather than a line in every reply. */
export class UsageWarning {
  readonly #views: () => readonly ChatView[];

  /** Persist only the displayed number and reset time for a known weekly period. */
  #dismissed(key: string, usage: Usage): Usage | undefined {
    const saved = this.#closed.get(key);
    if (saved || usage.window !== 'seven_day' || !usage.resetsAt || usage.status !== 'allowed_warning') return saved;

    return storedDismissal(key, usage);
  }

  #dismiss(key: string, usage: Usage): void {
    this.#closed.set(key, usage);
    if (usage.window !== 'seven_day' || !usage.resetsAt || usage.status !== 'allowed_warning') return;

    try {
      globalThis.window.localStorage.setItem(key, `${usage.resetsAt}/${usage.used ?? 0}`);
    } catch {
      // Keep the in-memory choice.
    }
  }
  #usage: Usage | null = null;
  /** The warning you closed: it comes back when there's something new to say. */
  readonly #closed = new Map<string, Usage>();
  #recorded = '';

  constructor(views: () => readonly ChatView[]) {
    this.#views = views;
  }

  /** False when there are no usage credits, as far as is known. */
  get hasCredits(): boolean {
    return this.#usage?.credits !== false;
  }

  note(usage: Usage): void {
    this.#usage = usage;
    this.#paintAll();
  }

  paint(view: ChatView): void {
    const usage = this.#usage;
    const key = `lsai-usage-${JSON.stringify([view.tab.chatId ?? view.tab.id, usage?.window])}`;
    const isShown =
      view.selectedProvider === 'claude' && usage !== null && !staysDismissed(this.#dismissed(key, usage), usage);

    if (isShown && usage.status !== 'allowed' && this.#recorded !== warningKey(usage)) {
      this.#recorded = warningKey(usage);
      recordWarning('Claude plan limit', { source: 'plan', provider: 'claude', used: usage.used });
    }

    view.setBanner(isShown ? usageText(usage) : null, () => {
      if (usage) this.#dismiss(key, usage);

      this.#paintAll();
    });
  }

  #paintAll(): void {
    for (const view of this.#views()) this.paint(view);
  }
}

function storedDismissal(key: string, usage: Usage): Usage | undefined {
  try {
    const raw = globalThis.window.localStorage.getItem(key);
    if (!raw) return;

    const [reset, used] = raw.split('/').map(Number);
    if (reset === usage.resetsAt && used !== undefined && used >= 0 && used <= 1) return { ...usage, used };
  } catch {
    // Some hosts disable storage. The in-memory choice still works.
  }

  return;
}
