import { createHash } from 'node:crypto';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import type { ProjectChoice, ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import { FULL_BRIEF } from '../../../../core/src/projects/project-brief.ts';
import { PROJECT_ERROR, PROJECT_PARTLY_HIDDEN } from '../../../../core/src/projects/project-constants.ts';
import type { ProjectMembers } from '../../../../core/src/projects/project-members.ts';
import { listProjects, ProjectError, readProject } from '../../../../core/src/projects/project-page.ts';
import type { ProjectRequest, ProjectText } from '../../../../core/src/projects/project-page.ts';
import { ProjectScopes } from '../../../../core/src/projects/project-scopes.ts';
import type { SavedChatScope } from '../../../../core/src/contracts/project-access.ts';
import type { ProjectAccess } from '../../../../core/src/contracts/tool.ts';
import { formatProject, PROJECT_UNCHANGED } from '../../../../core/src/projects/project-prompt.ts';
import type { ReadToolDeps } from '../../../../core/src/tools/graph-read-contracts.ts';
import type { ContentReview, ReviewPlace } from '../../approvals/content-review/index.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { Provider, TurnInfo } from '../../providers/provider-types.ts';
import { answeringRecipients, recipientKey } from '../../providers/turn-prompt.ts';
import type { ChatStore } from '../chat-store/index.ts';
import type { SavedChatFinder, SavedChatOwners } from '../../rag/past-chat-sources.ts';
import { TurnError } from './turn-error.ts';

const REVIEWED_AS = { brief: 'the project of this chat', instructions: "the project's instructions" } as const;
const MAX_RECIPIENTS = 160;
const NO_CHATS: ReadonlySet<string> = new Set();

/** The project of a chat, as the model that answers may read it. */
export type ChatProject = {
  uuid: string;
  /** Of the whole text, for the context budget. */
  length: number;
  /** The text for one prompt. A session that still has it gets one line instead. */
  deliver: (turn: TurnInfo) => string;
};
export type ProjectPlace = {
  locality: Locality;
  place: Omit<ReviewPlace, 'what'>;
  review: ContentReview | undefined;
} & Pick<ProjectRequest, 'withheldPages'>;
type ChatProjectsOptions = {
  graph: ReadToolDeps;
  audit: Pick<AuditLog, 'record'>;
  /** Without it a search of one project finds no past chats. */
  savedChats?: Pick<SavedChatFinder, 'owners'>;
};
type ChatScopeOf = (project: string) => Promise<SavedChatScope>;
type Delivery = Pick<ProjectText, 'sentUuids' | 'hiddenCount'> & { text: string };

/** The chats, by the block each starts with, whose project fits. */
function chatsWhere(
  owners: SavedChatOwners,
  fits: (project: string | null | undefined) => boolean,
): ReadonlySet<string> {
  return new Set([...owners].flatMap(([root, project]) => (fits(project) ? [root] : [])));
}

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
  readonly #savedChats: ChatProjectsOptions['savedChats'];
  readonly #sent = new Map<string, string>();

  constructor({ graph, audit, savedChats }: ChatProjectsOptions) {
    this.#savedChats = savedChats;
    this.#graph = graph;
    this.#audit = audit;
    this.#scopes = new ProjectScopes(graph);
  }

  /** What the searches for one message stay inside, when there is such a project. */
  access(uuid: string | null | undefined, locality: Locality): ProjectAccess | undefined {
    if (!uuid) return undefined;

    const project = this.#scopes.access({ uuid, locality }, false);
    const savedChats = this.#savedChats;
    if (!savedChats) return project;

    return {
      ...project,
      chats: async () => {
        const projects = await this.#projectIds(await project.members());
        return chatsWhere(await savedChats.owners(), (owner) => !!owner && projects.has(owner));
      },
    };
  }

  /**
   * The saved chats that an app tied to this project finds: of the project and its sub-projects, and more if the user
   * picked that. Never of a project whose chats the user keeps from apps. Such an app always counts as cloud.
   */
  async chatsForApp(uuid: string, scopeOf: ChatScopeOf): Promise<ReadonlySet<string>> {
    const scope = await scopeOf(uuid);
    const own = await this.#visibleProjects(uuid);
    if (!this.#savedChats || scope === 'none' || !own.has(uuid.toLowerCase())) return NO_CHATS;

    const owners = await this.#savedChats.owners();
    const others = scope === 'all' ? await this.#visibleOwners(owners) : [];
    const projects = await this.#sharedProjects([...own, ...others], scopeOf);
    return chatsWhere(owners, (owner) => (owner === null ? scope !== 'project' : !!owner && projects.has(owner)));
  }

  /** The projects of saved chats that a cloud model may see. */
  async #visibleOwners(owners: SavedChatOwners): Promise<string[]> {
    const projects = [...new Set(owners.values())].flatMap((owner) => owner ?? []);
    const visible = await Promise.all(projects.map((project) => this.#visibleProjects(project)));
    return projects.filter((project, index) => visible[index]?.has(project));
  }

  async #sharedProjects(projects: readonly string[], scopeOf: ChatScopeOf): Promise<ReadonlySet<string>> {
    const scopes = await Promise.all(projects.map(scopeOf));
    return new Set(projects.filter((_, index) => scopes[index] !== 'none'));
  }

  /** None for a project that is gone or hidden: then an app finds its other notes and no chats. */
  async #visibleProjects(uuid: string): Promise<ReadonlySet<string>> {
    try {
      return await this.#projectIds(await this.#scopes.members({ uuid, locality: 'cloud' }));
    } catch (error) {
      if (error instanceof ProjectError) return new Set();

      throw error;
    }
  }

  /** The project and its sub-projects, as far as this model may see them. */
  async #projectIds({ sets }: ProjectMembers): Promise<ReadonlySet<string>> {
    const pages = await this.#graph.reader.byIds([...sets.projectIds]);
    return new Set(pages.flatMap(({ uuid }) => uuid?.toLowerCase() ?? []));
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
  async load(uuid: string, { place, review, ...reader }: ProjectPlace): Promise<ChatProject> {
    const project = await this.#read({ uuid, ...reader });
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
    for (const key of answeringRecipients(chatId, recipient)) this.#sent.delete(key);
  }

  async #read(request: Omit<ProjectRequest, 'plan'>): Promise<ProjectText> {
    try {
      return await readProject(this.#graph, { ...request, plan: FULL_BRIEF });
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
