import { editPrompt } from '../mode-prompt.ts';
import type { PromptPort } from '../mode-prompt.ts';
import type { MeetingModels } from '../project-import-dialog/meeting-form.ts';
import type { ProjectApp } from '../../../../core/src/contracts/project-access.ts';
import { MAX_WHOLE_PROJECT_CHARACTERS } from '../../../../core/src/contracts/projects.ts';
import type { ProjectChoice, ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, setChildren, updateElement } from '../../shared/dom/element.ts';
import { PANEL_ROOT_SELECTOR } from '../../shared/dom/panel-root-constants.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { openMenu } from '../../shared/popup-menu/index.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import { CONTEXT_CHIPS_CLASS } from '../context-chips/context-chips-constants.ts';
import { openInvestigationsDialog } from '../investigations-dialog/index.ts';
import type { ChosenModel } from '../investigations-dialog/index.ts';
import { ProjectCard } from '../project-card/index.ts';
import { openNewerNotesDialog } from '../project-card/newer-notes-dialog.ts';
import { openProjectAppsDialog } from '../project-apps-dialog/index.ts';
import { openProjectImportDialog } from '../project-import-dialog/index.ts';
import { ChatProject } from './chat-project.ts';
import type { KnownProjects } from './chat-project.ts';
import { ProjectMenu } from './project-menu.ts';
import { PROJECT_CHIP_ICON_PX, PROJECT_CLASS, PROJECT_TEXT } from './project-picker-constants.ts';
import type { ProjectsPort } from './types.ts';

export type { ProjectsPort } from './types.ts';

export type ProjectPickerOptions = {
  prompts?: PromptPort | null;
  meetingModels: () => MeetingModels;
  doc: Document;
  /** Absent where projects can't be read, which hides them. */
  port: ProjectsPort | undefined;
  tab: Pick<Tab, 'project'>;
  /** The model of this chat now. */
  model: () => ChosenModel;
  /** The tab has another choice to save. */
  onChange: () => void;
  /** The chat belongs to another project already, so this one gets a chat of its own. */
  onOtherProject: (uuid: string) => void;
  /** The user chose here. */
  onPick: () => void;
  /** Puts a question into the text box. */
  onAsk: (text: string) => void;
};

/** The project a chat belongs to: a chip above the text box, and a row of the + menu. Both open the list. */
export class ProjectPicker extends Component {
  readonly #options: ProjectPickerOptions;
  /** Where the project stands. Its place is above the text box. */
  readonly card: ProjectCard;
  readonly #project: ChatProject;
  readonly #name: HTMLElement;
  readonly #chip: HTMLButtonElement;
  /** The project menu and leave button share one pill. */
  readonly #current: HTMLElement;
  /** Only the latest read counts: an older one may answer after it. */
  #reads = 0;
  #isPreloading = false;

  constructor(options: ProjectPickerOptions) {
    const { doc, tab } = options;
    super(createElement(doc, 'div', { className: CONTEXT_CHIPS_CLASS.chips }));
    this.#options = options;
    this.#project = new ChatProject(tab);
    this.card = new ProjectCard({
      ...{ doc, port: options.port?.review, ask: options.onAsk },
      openBlock: (uuid) => options.port?.openProject(uuid),
    });
    this.#name = createElement(doc, 'span', { className: PROJECT_CLASS.name });
    this.#chip = createButton(doc, {
      className: PROJECT_CLASS.chip,
      title: PROJECT_TEXT.chipTitle,
      content: [
        icon(doc, 'folder', PROJECT_CHIP_ICON_PX.folder),
        this.#name,
        icon(doc, 'chevron', PROJECT_CHIP_ICON_PX.chevron),
      ],
      signal: this.signal,
      onClick: () => openMenu(this.#chip, this.#menu()),
    });
    const leave = createButton(doc, {
      className: PROJECT_CLASS.leave,
      title: PROJECT_TEXT.leave,
      icon: icon(doc, 'close', PROJECT_CHIP_ICON_PX.leave),
      signal: this.signal,
      onClick: () => this.#pick(null),
    });
    this.#current = createElement(doc, 'span', { className: PROJECT_CLASS.current, children: [this.#chip, leave] });
    this.refresh();
  }

  /** What the next message says about the project. Undefined says nothing. */
  get choice(): ProjectChoice | undefined {
    return this.#options.port ? this.#project.choice : undefined;
  }

  /** The chat was drawn, and this is the project its engine has on record. */
  showRecorded(uuid: string | undefined): void {
    this.#project.showRecorded(uuid);
    this.refresh();
  }

  markSent(choice: ProjectChoice | undefined): void {
    this.#project.markSent(choice);
    this.card.hide();
    this.#paint();
  }

  /** Reads the list before the menu opens, so that it is drawn at its full height. */
  async preload(): Promise<void> {
    if (this.#project.known !== undefined || this.#isPreloading || !this.#options.port) return;

    this.#isPreloading = true;
    await this.#read();
    this.#isPreloading = false;
  }

  /** Reads the names again. Another graph can be open now, or the page can have a new name. */
  refresh(): void {
    this.#paint();
    if (this.#project.uuid !== null) void this.#read();
  }

  /** The project's row of the + menu, which `anchor` opened. */
  menuRows(anchor: HTMLElement): MenuRow[] {
    if (!this.#options.port) return [];

    const { summary } = this.#project;
    return [
      {
        kind: 'item',
        name: 'folder',
        label: summary ? PROJECT_TEXT.menuRowFor(summary.name) : PROJECT_TEXT.menuRow,
        title: summary ? `${summary.name}\n${PROJECT_TEXT.menuRowTitle}` : PROJECT_TEXT.menuRowTitle,
        pick: () => openMenu(anchor, this.#menu()),
      },
    ];
  }

  #menu(): MenuRow[] {
    const { doc, port } = this.#options;
    if (!port) return [];

    return [
      { kind: 'group', label: PROJECT_TEXT.heading },
      {
        kind: 'section',
        create: (menu) =>
          new ProjectMenu({
            ...{ doc, port, menu, known: this.#project.known, current: this.#project.uuid },
            onApps: (project, app) => this.#openApps(project, app),
            onInstructions: (project) => this.#editInstructions(project),
            onReview: (project) => this.#openReview(project),
            onImport: (project) => this.#openImport(project),
            onInvestigations: (project) => this.#openInvestigations(project),
            onRead: (projects) => this.#know(projects),
            onPick: (project) => this.#pick(project),
          }).root,
      },
    ];
  }

  #openApps(project: ProjectSummary, app: ProjectApp): void {
    const { doc, port } = this.#options;
    const host = this.root.closest<HTMLElement>(PANEL_ROOT_SELECTOR);
    if (host && port?.apps) openProjectAppsDialog({ doc, host, project, app, port: port.apps });
  }

  #editInstructions({ uuid, name }: ProjectSummary): void {
    const { doc, port } = this.#options;
    const instructions = port?.instructions;
    if (!instructions) return;

    editPrompt(doc, {
      title: PROJECT_TEXT.instructionsFor(name),
      limit: MAX_WHOLE_PROJECT_CHARACTERS,
      placeholder: PROJECT_TEXT.instructionsHint,
      read: () => instructions.read(uuid),
      save: (text) => instructions.save(uuid, text),
    });
  }

  #openReview(project: ProjectSummary): void {
    const { doc, port, onAsk: ask } = this.#options;
    const host = this.root.closest<HTMLElement>(PANEL_ROOT_SELECTOR);
    if (!host || !port?.review) return;

    openNewerNotesDialog({ doc, host, project, ask, port: port.review, openBlock: port.openProject });
  }

  #openImport(project: ProjectSummary): void {
    const { doc, port, meetingModels } = this.#options;
    const host = this.root.closest<HTMLElement>(PANEL_ROOT_SELECTOR);

    if (host && port?.files) {
      openProjectImportDialog({
        doc,
        host,
        project,
        prompts: this.#options.prompts,
        models: meetingModels(),
        port: port.files,
        openJournal: port.openProject,
      });
    }
  }

  #openInvestigations(project: ProjectSummary): void {
    const { doc, port, model } = this.#options;
    const host = this.root.closest<HTMLElement>(PANEL_ROOT_SELECTOR);
    if (!host || !port?.investigations) return;

    const { openProject: openBlock, investigations } = port;
    openInvestigationsDialog({
      prompts: this.#options.prompts,
      doc,
      host,
      project,
      openBlock,
      port: investigations,
      model: model(),
    });
  }

  /** The card's own timers and buttons end with the chat. */
  override destroy(): void {
    this.card.destroy();
    super.destroy();
  }

  async #read(): Promise<void> {
    this.#reads += 1;
    const read = this.#reads;
    // Without the list, the engine decides whether it can use the project.
    const projects = await this.#options.port?.list().catch(() => undefined);
    if (read === this.#reads && !this.signal.aborted) this.#know(projects);
  }

  #know(projects: KnownProjects): void {
    this.#reads += 1;
    this.#project.known = projects;
    this.#paint();
    if (projects) this.card.show(this.#project.summary ?? null);
  }

  #pick(project: ProjectSummary | null): void {
    const { onChange, onOtherProject, onPick } = this.#options;

    if (project && this.#project.needsOwnChat(project.uuid)) {
      onOtherProject(project.uuid);
      return;
    }

    // A project made just now isn't in the list that was read before.
    if (project) this.#know([...(this.#project.known ?? []).filter(({ uuid }) => uuid !== project.uuid), project]);

    this.#project.choose(project?.uuid ?? null);
    this.refresh();
    onChange();
    onPick();
  }

  #paint(): void {
    const { uuid, summary, isElsewhere } = this.#project;
    const isShown = uuid !== null && this.#options.port !== undefined;
    updateElement(this.#name, { text: isElsewhere ? PROJECT_TEXT.elsewhere : (summary?.name ?? PROJECT_TEXT.unnamed) });
    const title = isElsewhere ? PROJECT_TEXT.elsewhereTitle : PROJECT_TEXT.chipTitle;
    updateElement(this.#chip, { title: summary ? `${summary.name}\n${title}` : title });
    this.#chip.classList.toggle(PROJECT_CLASS.elsewhere, isElsewhere);
    // The chip stays where it is: its menu hangs on it, and the keyboard can be there.
    if (this.root.contains(this.#chip) !== isShown) setChildren(this.root, [isShown && this.#current]);
  }
}
