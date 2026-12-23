import { RESEARCH_SKILLS } from '../../../../core/src/skills/research-skills.ts';
import { MAX_SKILLS_PER_MESSAGE } from '../../../../core/src/contracts/skills.ts';
import type { SkillRef, SkillSummary } from '../../../../core/src/contracts/skills.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import type { ElementChildren } from '../../shared/dom/element.ts';
import {
  clickFirstRow,
  keepListHeight,
  menuActionRow,
  menuCheckRow,
  menuHint,
  menuList,
  menuTextBox,
  updateCheckRow,
} from '../../shared/popup-menu/menu-section.ts';
import { POPUP_MENU_CLASS } from '../../shared/popup-menu/popup-menu-constants.ts';
import type { MenuHandle } from '../../shared/popup-menu/index.ts';
import { filterSkills } from './filter-skills.ts';
import { SKILL_TEXT } from './skill-picker-constants.ts';
import type { SkillsPort } from './types.ts';

/** What the page holds; undefined until it was read, null when the graph has no such page. */
export type KnownSkills = readonly SkillSummary[] | null | undefined;

export type SkillMenuOptions = {
  doc: Document;
  port: SkillsPort;
  menu: MenuHandle;
  /** The last list, shown at once while the page is read again. */
  known: KnownSkills;
  picked: () => readonly SkillRef[];
  onAdd: () => void;
  onRead: (skills: KnownSkills) => void;
  onPick: (skill: SkillRef) => void;
};

/** The skills part of the + menu: a search box, the skills under it, and the way to their page. */
export class SkillMenu {
  readonly root: HTMLElement;
  readonly #options: SkillMenuOptions;
  readonly #search: HTMLInputElement;
  readonly #list: HTMLElement;
  readonly #updates = new Set<() => void>();
  #skills: readonly SkillSummary[] = [];

  constructor(options: SkillMenuOptions) {
    const { doc, known } = options;
    this.#options = options;
    this.#list = menuList(doc, SKILL_TEXT.heading);
    this.#search = menuTextBox(options, {
      label: SKILL_TEXT.search,
      onInput: () => {
        keepListHeight(this.#list);
        this.#paintMatches();
      },
      onEnter: () => clickFirstRow(this.#list),
    });
    this.root = createElement(doc, 'div', { className: POPUP_MENU_CLASS.section });
    if (known === undefined) this.#show([this.#search, this.#hint(SKILL_TEXT.loading)]);
    else this.#showSkills(known);

    void this.#read();
  }

  async #read(): Promise<void> {
    const { port, menu, known, onRead } = this.#options;

    try {
      const skills = await port.list();
      onRead(skills);
      // The same list again must not take the focus from a row.
      if (menu.signal.aborted || JSON.stringify(skills) === JSON.stringify(known)) return;

      this.#showSkills(skills);
    } catch (error) {
      onRead(undefined);
      if (!menu.signal.aborted) this.#show([this.#hint(errorMessage(error, SKILL_TEXT.listFailed))]);
    }
  }

  #showSkills(skills: readonly SkillSummary[] | null): void {
    this.#skills = [...(skills ?? []), ...RESEARCH_SKILLS];
    this.#paintMatches();
    this.#show([this.#search, this.#list, this.#addRow(), skills && this.#editRow()]);
  }

  #show(rows: ElementChildren): void {
    const wasTyping = this.#options.doc.activeElement === this.#search;
    setChildren(this.root, rows);
    // Moving the box takes the focus from it.
    if (wasTyping) this.#search.focus({ preventScroll: true });

    this.#options.menu.layout();
  }

  #paintMatches(): void {
    this.#updates.clear();
    const rows = filterSkills(this.#skills, this.#search.value).map((skill) => this.#skillRow(skill));
    setChildren(this.#list, rows.length > 0 ? rows : [this.#hint(SKILL_TEXT.noMatch)]);
  }

  #skillRow({ uuid, name, description }: SkillSummary): HTMLButtonElement {
    const { menu, picked, onPick } = this.#options;

    const state = () => {
      const selection = picked();
      const isChecked = selection.some((skill) => skill.uuid === uuid);
      const isDisabled = !isChecked && selection.length >= MAX_SKILLS_PER_MESSAGE;
      return { isChecked, isDisabled, title: isDisabled ? SKILL_TEXT.limit : description || name };
    };

    const row = menuCheckRow(this.#options, {
      ...{ name, detail: description, ...state() },
      onClick: () => {
        onPick({ uuid, name });
        for (const update of this.#updates) update();
        menu.layout();
      },
    });
    this.#updates.add(() => updateCheckRow(row, state()));
    return row;
  }

  #hint(text: string): HTMLElement {
    return menuHint(this.#options.doc, text);
  }

  #editRow(): HTMLElement {
    const { port, menu } = this.#options;
    return menuActionRow(this.#options, {
      label: SKILL_TEXT.edit,
      title: SKILL_TEXT.editTitle,
      name: 'pencil',
      onClick: () => {
        menu.close();
        port.openPage();
      },
    });
  }

  #addRow(): HTMLElement {
    const { menu, port, onAdd } = this.#options;
    if (!port.add) return this.#hint(SKILL_TEXT.createInLogseq);

    return menuActionRow(this.#options, {
      label: SKILL_TEXT.add,
      title: SKILL_TEXT.addTitle,
      name: 'plus',
      onClick: () => {
        menu.close();
        onAdd();
      },
    });
  }
}
