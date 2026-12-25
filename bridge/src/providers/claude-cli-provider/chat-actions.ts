import type { ToolApprovalPort } from '../../../../core/src/tools/tool-runner.ts';
import { readFiniteNumber, readText } from '../../../../core/src/shared/field-readers.ts';
import type { TurnRequest } from '../provider-types.ts';
import {
  APPROVAL_TARGET,
  APPROVAL_TITLES,
  CARD_ANSWER,
  CHAT_ACTIONS,
  MAX_ACTION_TEXT_CHARS,
  MAX_POPUP_CHARS,
  SCHEDULE_WARNING,
  WAKEUP_SECONDS,
} from './chat-actions-constants.ts';
import { cronMatcher } from './chat-schedules.ts';
import type { ChatSchedules, NewSchedule } from './chat-schedules.ts';
import { PERMISSION_TOOL } from './permission-tool.ts';
import type { PermissionReview } from './permission-tool.ts';

export { CHAT_ACTIONS } from './chat-actions-constants.ts';

type ActionArguments = Record<string, unknown>;
type ChatActionDefinition = { name: string; description: string; inputSchema: unknown };
type Question = { title: string; text: string; warnings?: string[] };

export type ChatActionLinks = {
  sessionId: string;
  approvals: ToolApprovalPort;
  schedules: ChatSchedules;
  /** Only when Claude Code has to ask about a tool this turn. */
  permissions?: PermissionReview | undefined;
};

/** The chat's own tools for one Claude turn: popups, questions, planning, artifacts and schedules. */
export class ChatActions {
  readonly definitions: ChatActionDefinition[];
  readonly #turn: TurnRequest;
  readonly #links: ChatActionLinks;
  #isPlanning = false;

  constructor(turn: TurnRequest, links: ChatActionLinks) {
    this.#turn = turn;
    this.#links = links;
    this.definitions = links.permissions ? [...CHAT_ACTIONS, PERMISSION_TOOL] : CHAT_ACTIONS;
  }

  planning(): boolean {
    return this.#isPlanning;
  }

  async run(name: string, input: ActionArguments): Promise<string> {
    if (this.#turn.signal.aborted) throw new Error('Cancelled');

    const { permissions } = this.#links;
    if (permissions && name === PERMISSION_TOOL.name) return permissions(input);

    const answer = this.#runWithoutText(name, input);
    if (answer !== null) return answer;

    const text = actionText(input);

    switch (name) {
      case 'PushNotification':
        return this.#notify(text);
      case 'Artifact':
        return this.#display('Artifact', text);
      case 'ReportFindings':
        return this.#display('Findings', text);
      case 'CronCreate':
        return this.#schedule(name, text, cronSchedule(input));
      case 'ScheduleWakeup':
        return this.#schedule(name, text, wakeupSchedule(input));
      default:
        return this.#ask(name, text);
    }
  }

  /** The actions that need no text, or null when `name` is not one of them. */
  #runWithoutText(name: string, input: ActionArguments): string | null {
    const { schedules, sessionId } = this.#links;
    const { chatId } = this.#turn;
    if (name === 'CronList') return JSON.stringify(schedules.list(chatId, sessionId));

    if (name === 'EnterPlanMode') {
      this.#isPlanning = true;
      return 'Planning started. Submit your plan with ExitPlanMode.';
    }

    if (this.#isPlanning && (name.startsWith('Cron') || name === 'ScheduleWakeup')) throw new Error('Planning');
    if (name !== 'CronDelete') return null;

    return schedules.remove(chatId, sessionId, String(input.id)) ? 'Cancelled' : 'No matching job';
  }

  #notify(text: string): string {
    this.#turn.emit({ type: 'notice', code: 'chat.notification', message: text.slice(0, MAX_POPUP_CHARS) });
    return 'Sent to Logseq chat';
  }

  #display(heading: string, text: string): string {
    this.#turn.emit({ type: 'text.delta', text: `\n\n### ${heading}\n\n${text}\n\n` });
    return 'Displayed in chat';
  }

  async #schedule(name: string, prompt: string, { when, repeat, timing }: Timing): Promise<string> {
    const { schedules, sessionId } = this.#links;
    const description = `${repeat ? 'Recurring' : 'Once'} · ${timing}\n${prompt}`;
    const question = { title: APPROVAL_TITLES.schedule, text: description, warnings: [SCHEDULE_WARNING] };
    if (!(await this.#approved(name, question))) return CARD_ANSWER.notScheduled;

    return `Scheduled ${schedules.add(this.#turn, { sessionId, prompt, description, when, repeat })}`;
  }

  async #ask(name: string, text: string): Promise<string> {
    const isPlan = name === 'ExitPlanMode';
    const title = isPlan ? APPROVAL_TITLES.plan : APPROVAL_TITLES.question;
    if (!(await this.#approved(name, { title, text }))) return isPlan ? CARD_ANSWER.planRefused : CARD_ANSWER.no;
    if (isPlan) this.#isPlanning = false;

    return CARD_ANSWER.yes;
  }

  async #approved(name: string, { title, text, warnings = [] }: Question): Promise<boolean> {
    const { approvals } = this.#links;
    const { chatId, turnId, signal } = this.#turn;
    const { view, decision } = await approvals.request(chatId, turnId, {
      tool: `claude_${name}`,
      alwaysAsk: true,
      target: APPROVAL_TARGET,
      title,
      body: { kind: 'text', text },
      warnings,
    });
    const isApproved = decision.decision === 'apply' && !signal.aborted;
    approvals.resolved(view, isApproved ? 'applied' : 'rejected', isApproved ? 'Accepted' : 'Declined');
    return isApproved;
  }
}

type Timing = Pick<NewSchedule, 'when' | 'repeat'> & { timing: string };

function actionText(input: ActionArguments): string {
  const text = readText(input.text)?.trim() ?? '';
  if (text === '' || text.length > MAX_ACTION_TEXT_CHARS) throw new Error('Invalid text');

  return text;
}

function cronSchedule({ cron, repeat }: ActionArguments): Timing {
  const expression = readText(cron) ?? '';
  return { when: cronMatcher(expression), repeat: repeat === true, timing: `${expression} local time` };
}

function wakeupSchedule({ seconds }: ActionArguments): Timing {
  const delay = readFiniteNumber(seconds);

  if (delay === undefined || !Number.isInteger(delay) || delay < WAKEUP_SECONDS.min || delay > WAKEUP_SECONDS.max) {
    throw new Error('Invalid delay');
  }

  return { when: delay, repeat: false, timing: `${delay} seconds` };
}
