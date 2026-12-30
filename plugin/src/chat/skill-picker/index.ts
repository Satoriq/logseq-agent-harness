import { skillOnlyText } from '../../../../core/src/contracts/skills.ts';
import type { SkillRef } from '../../../../core/src/contracts/skills.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { PANEL_ROOT_SELECTOR } from '../../shared/dom/panel-root-constants.ts';
import { menuFold } from '../../shared/popup-menu/menu-fold.ts';
import type { MenuHandle, MenuRow } from '../../shared/popup-menu/index.ts';
import { CONTEXT_CHIPS_CLASS } from '../context-chips/context-chips-constants.ts';
import { openSkillDialog } from './skill-dialog.ts';
import { SkillMenu } from './skill-menu.ts';
import type { KnownSkills } from './skill-menu.ts';
import { SKILL_CLASS, SKILL_TEXT } from './skill-picker-constants.ts';
import type { SkillsPort } from './types.ts';

export type { SkillsPort } from './types.ts';

export type SkillPickerOptions = {
  doc: Document;
  /** Absent where skills can't be read, which hides them. */
  port: SkillsPort | undefined;
  onChange: () => void;
  /** The user picked or removed one. */
  onPick: () => void;
};

/** The skills picked for the next message: chips above the text box, and their part of the + menu. */
export class SkillPicker extends Component {
  readonly #options: SkillPickerOptions;
  #picked: readonly SkillRef[] = [];
  #known: KnownSkills;
  #isOpen = false;
  #isReading = false;

  constructor(options: SkillPickerOptions) {
    super(createElement(options.doc, 'div', { className: CONTEXT_CHIPS_CLASS.chips }));
    this.#options = options;
  }

  get picked(): readonly SkillRef[] {
    return this.#picked;
  }

  replace(skills: readonly SkillRef[]): void {
    const { doc, onChange } = this.#options;
    this.#picked = skills;
    setChildren(
      this.root,
      skills.map((skill) =>
        createButton(doc, {
          className: CONTEXT_CHIPS_CLASS.pinned,
          label: SKILL_TEXT.picked(skill.name),
          title: SKILL_TEXT.pickedTitle,
          signal: this.signal,
          onClick: () => this.#toggle(skill),
        }),
      ),
    );
    onChange();
  }

  /** Reads the list before the menu opens, so that it is drawn at its full height. */
  async preload(): Promise<void> {
    if (this.#known !== undefined || this.#isReading) return;

    this.#isReading = true;
    const known = await this.#options.port?.list().catch(() => undefined);
    this.#isReading = false;
    // The menu can have read a newer list meanwhile.
    this.#known ??= known;
  }

  /** The skills' part of the + menu, which `anchor` opened. */
  menuRows(anchor: HTMLElement): MenuRow[] {
    const { port } = this.#options;
    return port ? [{ kind: 'section', create: (menu) => this.#fold(menu, port, anchor) }] : [];
  }

  #fold(menu: MenuHandle, port: SkillsPort, anchor: HTMLElement): HTMLElement {
    const { doc } = this.#options;
    return menuFold({
      ...{ doc, menu, label: SKILL_TEXT.heading, title: SKILL_TEXT.title, isOpen: this.#isOpen },
      note: () => SKILL_TEXT.note(this.#picked.length),
      onToggle: (isOpen) => (this.#isOpen = isOpen),
      create: (refresh) =>
        new SkillMenu({
          ...{ doc, port, menu, known: this.#known, picked: () => this.#picked },
          onAdd: () => this.#openDialog(port, anchor),
          onRead: (skills) => (this.#known = skills),
          onPick: (skill) => {
            this.#toggle(skill, false);
            refresh();
          },
        }).root,
    });
  }

  /** The menu opens again afterwards, with the new skill in its list. */
  #openDialog({ add }: SkillsPort, anchor: HTMLElement): void {
    const host = anchor.closest<HTMLElement>(PANEL_ROOT_SELECTOR);
    if (host && add) openSkillDialog({ doc: this.#options.doc, host, add, onAdded: () => anchor.click() });
  }

  #toggle(skill: SkillRef, focus = true): void {
    const others = this.#picked.filter(({ uuid }) => uuid !== skill.uuid);
    this.replace(others.length === this.#picked.length ? [...others, skill] : others);
    if (focus) this.#options.onPick();
  }
}

/** A message with only a skill gets a few words, because a model needs a question to answer. */
export function withSkillWords<Draft extends { text: string; skills?: readonly SkillRef[] }>(draft: Draft): Draft {
  if (draft.text !== '' || !draft.skills?.length) return draft;

  return { ...draft, text: skillOnlyText(draft.skills.length) };
}

/** On a sent message: the skills it used. */
export function usedSkills(doc: Document, skills: readonly SkillRef[] = []): HTMLElement | null {
  if (skills.length === 0) return null;

  return createElement(doc, 'div', {
    className: SKILL_CLASS.used,
    text: SKILL_TEXT.used(skills.map(({ name }) => name)),
  });
}
