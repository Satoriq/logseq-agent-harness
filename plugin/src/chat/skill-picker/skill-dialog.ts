import { NEW_SKILL_LIMIT } from '../../../../core/src/contracts/skills.ts';
import type { NewSkill } from '../../../../core/src/contracts/skills.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { settingsInput, settingsTextArea, stackedField } from '../settings-field.ts';
import { SKILL_DIALOG_CLASS, SKILL_DIALOG_KEY, SKILL_DIALOG_TEXT, SKILL_FIELD } from './skill-picker-constants.ts';

export type SkillDialogOptions = {
  doc: Document;
  host: HTMLElement;
  add: (skill: NewSkill) => Promise<void>;
  onAdded: () => void;
};

type SkillForm = { root: HTMLElement; focus: () => void; read: () => NewSkill };

function skillForm(doc: Document): SkillForm {
  const { nameChars, descriptionChars, instructionsChars } = NEW_SKILL_LIMIT;
  const name = settingsInput(doc, { ...SKILL_FIELD.name, type: 'text', maxLength: nameChars });
  const description = settingsInput(doc, { ...SKILL_FIELD.description, type: 'text', maxLength: descriptionChars });
  const instructions = settingsTextArea(doc, { ...SKILL_FIELD.instructions, maxLength: instructionsChars });
  const root = createElement(doc, 'div', {
    className: SKILL_DIALOG_CLASS.form,
    children: [
      stackedField(doc, { label: SKILL_FIELD.name.label, control: name }),
      stackedField(doc, { label: SKILL_FIELD.description.label, control: description }),
      stackedField(doc, { label: SKILL_FIELD.instructions.label, control: instructions }),
    ],
  });
  return {
    root,
    focus: () => name.focus(),
    read: () => ({
      name: name.value.trim(),
      description: description.value.trim(),
      instructions: instructions.value.trim(),
    }),
  };
}

/** A new skill for the page "AI skills". It is written only on the user's click. */
export function openSkillDialog({ doc, host, add, onAdded }: SkillDialogOptions): void {
  const { title, close: closeTitle, about, add: label, addTitle } = SKILL_DIALOG_TEXT;
  const modal = new ModalDialog({
    ...{ document: doc, host, label: title, title, closeTitle },
    instanceKey: SKILL_DIALOG_KEY,
  });
  const form = skillForm(doc);
  const status = createElement(doc, 'div');
  const say = (text: string, tone: 'neutral' | 'bad'): void => setChildren(status, [createStatusLine(doc, text, tone)]);

  const save = async (): Promise<void> => {
    const skill = form.read();

    if (skill.name === '' || skill.instructions === '') {
      say(SKILL_DIALOG_TEXT.incomplete, 'bad');
      return;
    }

    button.disabled = true;
    say(SKILL_DIALOG_TEXT.adding, 'neutral');

    try {
      await add(skill);
      if (modal.isClosed) return;

      modal.close();
      onAdded();
    } catch (error) {
      button.disabled = false;
      say(errorMessage(error, SKILL_DIALOG_TEXT.failed), 'bad');
    }
  };

  const button = createButton(doc, {
    ...{ className: SKILL_DIALOG_CLASS.primaryButton, label, title: addTitle },
    signal: modal.lifecycleSignal,
    onClick: () => void save(),
  });
  setChildren(modal.body, [createStatusLine(doc, about), form.root, status]);
  setChildren(modal.actions, [button]);
  modal.open();
  form.focus();
}
