import { createHash } from 'node:crypto';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import type { ProjectChoice, ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import { FULL_BRIEF } from '../../../../core/src/projects/project-brief.ts';
import { PROJECT_ERROR, PROJECT_PARTLY_HIDDEN } from '../../../../core/src/projects/project-constants.ts';
import { listProjects, ProjectError, readProject } from '../../../../core/src/projects/project-page.ts';
import type { ProjectText } from '../../../../core/src/projects/project-page.ts';
import { ProjectScopes } from '../../../../core/src/projects/project-scopes.ts';
import type { ProjectAccess } from '../../../../core/src/contracts/tool.ts';
import type { SearchScope } from '../../../../core/src/tools/search-scope.ts';
import { formatProject, PROJECT_UNCHANGED } from '../../../../core/src/projects/project-prompt.ts';
import type { ReadToolDeps } from '../../../../core/src/tools/graph-read-contracts.ts';
import type { ContentReview, ReviewPlace } from '../../approvals/content-review/index.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { Provider, TurnInfo } from '../../providers/provider-types.ts';
import { recipientKey } from '../../providers/turn-prompt.ts';
import type { ChatStore } from '../chat-store/index.ts';
import { TurnError } from './turn-error.ts';

const REVIEWED_AS = { brief: 'the project of this chat', instructions: "the project's instructions" } as const;
const MAX_RECIPIENTS = 160;

/** The project of a chat, as the model that answers may read it. */
export type ChatProject = {
  uuid: string;
  /** Of the whole text, for the context budget. */
  length: number;
  /** The text for one prompt. A session that still has it gets one line instead. */
  deliver: (turn: TurnInfo) => string;
};
export type ProjectPlace = { locality: Locality; place: Omit<ReviewPlace, 'what'>; review: ContentReview | undefined };
type Delivery = Pick<ProjectText, 'sentUuids' | 'hiddenCount'> & { text: string };

function fingerprintOf(text: string): string {
  return createHash('sha256').update(text).digest('base64url');
}

/**
 * Reads the projects on "AI Projects". Only a fingerprint is kept of what each session was sent, so a long
 * chat gets the project again only after it changed.
 */
export class ChatProjects {
  readonly #graph: ReadToolDeps;
  readonly #audit: Pick<AuditLog, 'record'>;
  readonly #scopes: ProjectScopes;
  readonly #sent = new Map<string, string>();

  constructor({ graph, audit }: { graph: ReadToolDeps; audit: Pick<AuditLog, 'record'> }) {
    this.#graph = graph;
    this.#audit = audit;
    this.#scopes = new ProjectScopes(graph);
  }

  /** What a chat's searches stay inside, unless the user widened this message. */
  access(uuid: string | null | undefined, locality: Locality, scope?: SearchScope): ProjectAccess | undefined {
    return uuid && !scope?.everywhere ? this.#scopes.access({ uuid, locality }, false) : undefined;
  }

  /** For a connection that may not leave the project. Such an app always counts as cloud. */
  limitTo(uuid: string): ProjectAccess {
    return this.#scopes.access({ uuid, locality: 'cloud' }, true);
  }

  /** Something was written, and it may belong to a project. */
  forgetMembers(): void {
    this.#scopes.forget();
  }

  /** For the Logseq AI app's menu; null without the page. The panel in Logseq reads its own list. */
  async list(): Promise<ProjectSummary[] | null> {
    await this.#graph.ensureGraph();
    return listProjects(this.#graph.reader);
  }

  /**
   * A project that can't be read refuses the message: an answer without it would look like one that knows
   * the project and follows its instructions.
   */
  async load(uuid: string, { locality, place, review }: ProjectPlace): Promise<ChatProject> {
    const project = await this.#read(uuid, locality);
    const brief = await review?.reviewText(project.brief, { ...place, what: REVIEWED_AS.brief });
    // Abort on that card has already stopped the turn, so the instructions need no second one.
    const instructions = brief?.aborted
      ? undefined
      : await review?.reviewText(project.instructions, { ...place, what: REVIEWED_AS.instructions });
    const text = formatProject({
      brief: brief?.text ?? project.brief,
      instructions: instructions?.text ?? project.instructions,
    });
    return {
      uuid: project.uuid,
      length: text.length,
      deliver: (turn) => this.#deliver(turn, { ...project, text }),
    };
  }

  /** The recipient may not have what it was sent any more, so the next message repeats it. */
  forget(chatId: string, recipient: string): void {
    this.#sent.delete(`${chatId}:${recipient}`);
  }

  async #read(uuid: string, locality: Locality): Promise<ProjectText> {
    try {
      return await readProject(this.#graph, { uuid, locality, plan: FULL_BRIEF });
    } catch (error) {
      const message = error instanceof ProjectError ? error.message : PROJECT_ERROR.unreadable;
      throw new TurnError(HTTP_STATUS.conflict, message);
    }
  }

  #deliver(turn: TurnInfo, { text, sentUuids, hiddenCount }: Delivery): string {
    const { chatId, turnId, locality } = turn;
    const key = recipientKey(turn);
    const fingerprint = fingerprintOf(text);
    const isKnown = this.#sent.get(key) === fingerprint;
    // The user reads it once for each version, not again for the agent that Kraken sends.
    if (!isKnown && hiddenCount > 0 && turn.mode !== 'kraken') turn.notice?.(PROJECT_PARTLY_HIDDEN);
    if (isKnown && turn.keepsContext === true) return PROJECT_UNCHANGED;
    if (turn.preview) return text;

    this.#remember(key, fingerprint);
    void this.#audit.record({ kind: 'tool', chatId, turnId, tool: 'project', locality, sentUuids, hiddenCount });
    return text;
  }

  #remember(key: string, fingerprint: string): void {
    const [oldest] = this.#sent.keys();
    if (this.#sent.size >= MAX_RECIPIENTS && oldest !== undefined) this.#sent.delete(oldest);

    this.#sent.set(key, fingerprint);
  }
}

/**
 * A session still holds the old project and its instructions, so a chat that leaves a project continues
 * in new ones. They get the conversation again, as this provider may see it.
 */
export async function leaveProject(
  { store, providers }: { store: Pick<ChatStore, 'get'>; providers: readonly Pick<Provider, 'renewSession'>[] },
  chatId: string,
  choice: ProjectChoice | undefined,
): Promise<void> {
  if (choice === undefined) return;

  const project = (await store.get(chatId))?.project;
  if (project === undefined || project === choice) return;

  for (const provider of providers) await provider.renewSession?.(chatId);
}
