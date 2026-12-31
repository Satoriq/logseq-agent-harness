import { PAUSED_FEATURES } from '../../../../core/src/contracts/paused-features.ts';
import type { ProjectApp } from '../../../../core/src/contracts/project-access.ts';
import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { ProjectCandidate } from '../../../../core/src/projects/project-page.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, setChildren, updateElement } from '../../shared/dom/element.ts';
import {
  clickFirstRow,
  keepListHeight,
  menuActionRow,
  menuHint,
  menuList,
  menuTextBox,
} from '../../shared/popup-menu/menu-section.ts';
import type { IconName } from '../../shared/icon-library/index.ts';
import type { MenuHandle } from '../../shared/popup-menu/index.ts';
import { POPUP_MENU_CLASS } from '../../shared/popup-menu/popup-menu-constants.ts';
import { hasEveryWord } from '../../shared/word-search.ts';
import type { KnownProjects } from './chat-project.ts';
import { PROJECT_TEXT } from './project-picker-constants.ts';
import type { ProjectEdits, ProjectsPort } from './types.ts';

export type ProjectMenuOptions = {
  doc: Document;
  port: ProjectsPort;
  menu: MenuHandle;
  /** The last list, shown at once while the page is read again. */
  known: KnownProjects;
  /** The page of the chat's project. */
  current: string | null;
  onApps: (project: ProjectSummary, app: ProjectApp) => void;
  onInstructions: (project: ProjectSummary) => void;
  onReview: (project: ProjectSummary) => void;
  onImport: (project: ProjectSummary) => void;
  onInvestigations: (project: ProjectSummary) => void;
  onRead: (projects: KnownProjects) => void;
  /** Null when the project was removed. */
  onPick: (project: ProjectSummary | null) => void;
};

type OpenProject = (project: ProjectSummary) => void;

const EXTRA_ROW = {
  instructions: { label: PROJECT_TEXT.instructions, title: PROJECT_TEXT.instructionsTitle },
  review: { label: PROJECT_TEXT.review, title: PROJECT_TEXT.reviewTitle },
  files: { label: PROJECT_TEXT.files, title: PROJECT_TEXT.filesTitle },
  investigations: { label: PROJECT_TEXT.investigations, title: PROJECT_TEXT.investigationsTitle },
  claudeCode: { label: PROJECT_TEXT.claudeCode, title: PROJECT_TEXT.claudeCodeTitle },
  codex: { label: PROJECT_TEXT.codex, title: PROJECT_TEXT.codexTitle },
} as const;

/** The menu of the user's projects: a search box, the projects, what can be done with them, and the form for a new one. */
export class ProjectMenu {
  readonly root: HTMLElement;
  readonly #options: ProjectMenuOptions;
  readonly #search: HTMLInputElement;
  readonly #list: HTMLElement;
  readonly #actions: HTMLElement;
  /** Says what went wrong, or what a new project is. */
  readonly #note: HTMLElement;
  #projects: readonly ProjectSummary[] = [];
  readonly #pageSlot: HTMLElement;
  /** The form for a new project is shown, so a list that arrives late must not replace it. */
  #isNaming = false;
  #isWorking = false;

  constructor(options: ProjectMenuOptions) {
    const { doc, known } = options;
    this.#options = options;
    this.#list = menuList(doc, PROJECT_TEXT.heading);
    this.#actions = createElement(doc, 'div', { className: POPUP_MENU_CLASS.actions });
    this.#pageSlot = createElement(doc, 'div', {
      children: [menuHint(doc, PROJECT_TEXT.checkingPage)],
    });
    this.#note = menuHint(doc, '');
    setAttributes(this.#note, { [DOM_ATTRIBUTE.ariaLive]: 'polite' });
    this.#search = menuTextBox(options, {
      label: PROJECT_TEXT.search,
      onInput: () => {
        keepListHeight(this.#list);
        this.#paintMatches();
      },
      onEnter: () => clickFirstRow(this.#list),
    });
    this.root = createElement(doc, 'div', { className: POPUP_MENU_CLASS.section });
    if (known === undefined) this.#show([menuHint(doc, PROJECT_TEXT.loading)]);
    else this.#showProjects(known);

    options.menu.waitFor(this.#read());
  }

  #cannotUpdate() {
    return this.#options.menu.signal.aborted || this.#isNaming;
  }
  async #read(): Promise<void> {
    const { port, menu, known, onRead } = this.#options;
    const candidate = port.edit?.candidate().catch(() => null) ?? null;

    try {
      const projects = await port.list();
      onRead(projects);
      if (this.#cannotUpdate()) return;
      if (JSON.stringify(projects) !== JSON.stringify(known)) this.#showProjects(projects);

      const page = await candidate;
      if (this.#cannotUpdate() || !port.edit) return;

      // Only the final slot changes. Keep the other buttons, their positions and focus intact.
      setChildren(this.#pageSlot, page ? this.#pageRows(port.edit, page) : []);
      menu.layout();
    } catch (error) {
      onRead(undefined);
      if (this.#cannotUpdate()) return;

      updateElement(this.#note, { text: errorMessage(error, PROJECT_TEXT.listFailed) });
      setChildren(this.#actions, []);
      this.#show([this.#note, this.#actions]);
    }
  }

  #showProjects(projects: readonly ProjectSummary[] | null): void {
    this.#projects = projects ?? [];
    this.#paintMatches();
    this.#showActions();
  }

  #showActions(): void {
    const { doc, port } = this.#options;
    const editRows = port.edit ? this.#editRows(port.edit) : [menuHint(doc, PROJECT_TEXT.inLogseq)];
    const project = this.#projects.find(({ uuid }) => uuid === this.#options.current);
    const groups = project ? [...this.#projectGroups(project), this.#removeRow(project), editRows] : [editRows];
    setChildren(this.#actions, this.#separated(groups));
    const listed = this.#projects.length > 0 ? [this.#search, this.#list] : [menuHint(doc, PROJECT_TEXT.about)];
    this.#show([...listed, this.#actions, this.#note]);
  }

  #show(parts: readonly HTMLElement[]): void {
    const { children } = this.root;
    // Putting the same box into the menu again would take the keyboard from it.
    const isShown = parts.length === children.length && parts.every((part, index) => part === children[index]);
    if (!isShown) setChildren(this.root, parts);

    this.#options.menu.layout();
  }

  #paintMatches(): void {
    const { doc, current } = this.#options;
    const rows = this.#projects
      .filter(({ name }) => hasEveryWord(name, this.#search.value))
      .map((project) =>
        menuActionRow(this.#options, {
          label: project.name,
          title: project.name,
          isOn: project.uuid === current,
          onClick: () => this.#pick(project),
        }),
      );
    setChildren(this.#list, rows.length > 0 ? rows : [menuHint(doc, PROJECT_TEXT.noMatch)]);
  }

  /** What changes the graph. Each writes only when its row is clicked. */
  #editRows(edit: ProjectEdits): HTMLElement[] {
    const create = menuActionRow(this.#options, {
      label: PROJECT_TEXT.create,
      title: PROJECT_TEXT.createTitle,
      name: 'plus',
      onClick: () => this.#showForm(edit),
    });
    return [create, this.#pageSlot];
  }

  #pageRows(edit: ProjectEdits, page: ProjectCandidate): HTMLElement[] {
    const adopt = menuActionRow(this.#options, {
      label: PROJECT_TEXT.adopt(page.name),
      title: PROJECT_TEXT.adoptTitle(page.name),
      name: 'page',
      onClick: () => void this.#run(() => edit.adopt(page), PROJECT_TEXT.adoptFailed),
    });
    if (!page.hasInstructions) return [adopt];

    return [adopt, menuHint(this.#options.doc, PROJECT_TEXT.adoptInstructions(page.name))];
  }

  /** Each group of rows has a line above it. */
  #separated(groups: readonly HTMLElement[][]): HTMLElement[] {
    return groups
      .filter((rows) => rows.length > 0)
      .map((rows) => createElement(this.#options.doc, 'div', { className: POPUP_MENU_CLASS.rows, children: rows }));
  }

  /** For a chat that has a project: its page, what can be done with it, and the apps that can work with it. */
  #projectGroups(project: ProjectSummary): HTMLElement[][] {
    const { port, menu } = this.#options;
    const open = menuActionRow(this.#options, {
      label: PROJECT_TEXT.open(project.name),
      title: `${project.name}\n${PROJECT_TEXT.openTitle}`,
      name: 'folder',
      onClick: () => {
        menu.close();
        port.openProject(project.uuid);
      },
    });
    const [own, ...others] = this.#extraGroups(project);
    return [[open, ...(own ?? [])], ...others];
  }

  #removeRow(project: ProjectSummary): HTMLElement[] {
    const { edit } = this.#options.port;
    if (!edit) return [];

    const row = menuActionRow(this.#options, {
      ...{ label: PROJECT_TEXT.remove, title: PROJECT_TEXT.removeTitle, name: 'trash' },
      onClick: () => this.#showRemoval(edit, project),
    });
    return [row];
  }

  /** A second step, with what stays and what goes. */
  #showRemoval(edit: ProjectEdits, project: ProjectSummary): void {
    this.#isNaming = true;

    const remove = async (): Promise<null> => {
      await edit.remove(project);
      return null;
    };

    const confirm = menuActionRow(this.#options, {
      label: PROJECT_TEXT.confirmRemove(project.name),
      title: `${project.name}\n${PROJECT_TEXT.removeTitle}`,
      name: 'trash',
      onClick: () => void this.#run(remove, PROJECT_TEXT.removeFailed),
    });
    const keep = menuActionRow(this.#options, {
      ...{ label: PROJECT_TEXT.keep, title: PROJECT_TEXT.keep, name: 'close' },
      onClick: () => this.#options.menu.close(),
    });
    updateElement(this.#note, { text: PROJECT_TEXT.removeHint(project.name) });
    this.#show([this.#note, confirm, keep]);
  }

  /** What only Logseq's own panel can do. Each opens a window of its own. */
  #extraGroups(project: ProjectSummary): HTMLElement[][] {
    const { port, menu, onApps, onInstructions, onReview, onImport, onInvestigations } = this.#options;
    const row = (text: { label: string; title: string; name: IconName }, open: OpenProject): HTMLElement =>
      menuActionRow(this.#options, {
        ...text,
        onClick: () => {
          menu.close();
          open(project);
        },
      });
    const own = port.instructions ? [row({ ...EXTRA_ROW.instructions, name: 'pencil' }, onInstructions)] : [];
    const work = [
      ...(port.review && !PAUSED_FEATURES.projectNewerNotes
        ? [row({ ...EXTRA_ROW.review, name: 'search' }, onReview)]
        : []),
      ...(port.investigations ? [row({ ...EXTRA_ROW.investigations, name: 'list' }, onInvestigations)] : []),
      ...(port.files ? [row({ ...EXTRA_ROW.files, name: 'plus' }, onImport)] : []),
    ];
    const apps = [
      row({ ...EXTRA_ROW.claudeCode, name: 'link' }, (chosen) => onApps(chosen, 'claude-code')),
      row({ ...EXTRA_ROW.codex, name: 'link' }, (chosen) => onApps(chosen, 'codex')),
    ];
    return [own, work, port.apps ? apps : []];
  }

  /** A second step before anything is written. What was searched for in vain is probably the name. */
  #showForm(edit: ProjectEdits): void {
    this.#isNaming = true;
    const create = () => void this.#run(() => edit.create(name.value), PROJECT_TEXT.createFailed);
    const name = menuTextBox(this.#options, { label: PROJECT_TEXT.name, onEnter: create });
    name.value = this.#search.value;
    const confirm = menuActionRow(this.#options, {
      label: PROJECT_TEXT.confirm,
      title: PROJECT_TEXT.confirmTitle,
      name: 'check',
      onClick: create,
    });
    updateElement(this.#note, { text: PROJECT_TEXT.nameHint });
    this.#show([name, confirm, this.#note]);
  }

  /** Writes to the graph, then picks the project. When that fails, the menu stays as it is and says why. */
  async #run(write: () => Promise<ProjectSummary | null>, failure: string): Promise<void> {
    if (this.#isWorking) return;

    this.#isWorking = true;
    updateElement(this.#note, { text: PROJECT_TEXT.working });

    try {
      this.#pick(await write());
    } catch (error) {
      updateElement(this.#note, { text: errorMessage(error, failure) });
      this.#options.menu.layout();
    } finally {
      this.#isWorking = false;
    }
  }

  #pick(project: ProjectSummary | null): void {
    const { menu, onPick } = this.#options;
    if (!menu.signal.aborted) menu.close();

    onPick(project);
  }
}
