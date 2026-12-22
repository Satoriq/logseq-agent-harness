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
  onApps: (project: ProjectSummary) => void;
  onReview: (project: ProjectSummary) => void;
  onImport: (project: ProjectSummary) => void;
  onInvestigations: (project: ProjectSummary) => void;
  onRead: (projects: KnownProjects) => void;
  /** Null for no project. */
  onPick: (project: ProjectSummary | null) => void;
};

type OpenProject = (project: ProjectSummary) => void;

const EXTRA_ROW = {
  review: { label: PROJECT_TEXT.review, title: PROJECT_TEXT.reviewTitle },
  files: { label: PROJECT_TEXT.files, title: PROJECT_TEXT.filesTitle },
  investigations: { label: PROJECT_TEXT.investigations, title: PROJECT_TEXT.investigationsTitle },
  apps: { label: PROJECT_TEXT.apps, title: PROJECT_TEXT.appsTitle },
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
  #candidate: ProjectCandidate | null = null;
  /** The form for a new project is shown, so a list that arrives late must not replace it. */
  #isNaming = false;
  #isWorking = false;

  constructor(options: ProjectMenuOptions) {
    const { doc, known } = options;
    this.#options = options;
    this.#list = menuList(doc, PROJECT_TEXT.heading);
    this.#actions = createElement(doc, 'div', { className: POPUP_MENU_CLASS.actions });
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

    void this.#read();
  }

  async #read(): Promise<void> {
    const { port, menu, known, onRead } = this.#options;
    const candidate = port.edit?.candidate().catch(() => null) ?? null;

    try {
      const projects = await port.list();
      onRead(projects);
      this.#candidate = await candidate;
      if (menu.signal.aborted || this.#isNaming) return;

      // The same list again must not take the keyboard from a row.
      if (JSON.stringify(projects) === JSON.stringify(known)) this.#showActions();
      else this.#showProjects(projects);
    } catch (error) {
      onRead(undefined);
      if (menu.signal.aborted || this.#isNaming) return;

      updateElement(this.#note, { text: errorMessage(error, PROJECT_TEXT.listFailed) });
      setChildren(this.#actions, this.#currentRows());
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
    setChildren(this.#actions, [...this.#currentRows(), ...editRows]);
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
    const page = this.#candidate;
    if (!page) return [create];

    const adopt = menuActionRow(this.#options, {
      label: PROJECT_TEXT.adopt(page.name),
      title: PROJECT_TEXT.adoptTitle,
      name: 'page',
      onClick: () => void this.#run(() => edit.adopt(page), PROJECT_TEXT.adoptFailed),
    });
    if (!page.hasInstructions) return [create, adopt];

    return [create, adopt, menuHint(this.#options.doc, PROJECT_TEXT.adoptInstructions(page.name))];
  }

  /** For a chat that has a project: the way to its page, and out of it. */
  #currentRows(): HTMLElement[] {
    const { port, menu, current } = this.#options;
    if (current === null) return [];

    const none = menuActionRow(this.#options, {
      label: PROJECT_TEXT.none,
      title: PROJECT_TEXT.noneTitle,
      name: 'close',
      onClick: () => this.#pick(null),
    });
    const project = this.#projects.find(({ uuid }) => uuid === current);
    if (!project) return [none];

    const open = menuActionRow(this.#options, {
      label: PROJECT_TEXT.open(project.name),
      title: PROJECT_TEXT.openTitle,
      name: 'folder',
      onClick: () => {
        menu.close();
        port.openProject(project.uuid);
      },
    });
    return [open, ...this.#extraRows(project), none, ...this.#removeRow(project)];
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
      title: PROJECT_TEXT.removeTitle,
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
  #extraRows(project: ProjectSummary): HTMLElement[] {
    const { port, menu, onApps, onReview, onImport, onInvestigations } = this.#options;
    const row = (text: { label: string; title: string; name: IconName }, open: OpenProject): HTMLElement =>
      menuActionRow(this.#options, {
        ...text,
        onClick: () => {
          menu.close();
          open(project);
        },
      });
    return [
      ...(port.review ? [row({ ...EXTRA_ROW.review, name: 'search' }, onReview)] : []),
      ...(port.investigations ? [row({ ...EXTRA_ROW.investigations, name: 'list' }, onInvestigations)] : []),
      ...(port.files ? [row({ ...EXTRA_ROW.files, name: 'plus' }, onImport)] : []),
      ...(port.apps ? [row({ ...EXTRA_ROW.apps, name: 'link' }, onApps)] : []),
    ];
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
