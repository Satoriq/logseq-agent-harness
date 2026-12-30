import { promptButton } from '../mode-prompt.ts';
import type { MeetingRequest } from '../../../../core/src/contracts/project-import.ts';
import type { Effort } from '../../../../core/src/contracts/provider.ts';
import type { ModelChoice } from '../../shared/popup-menu/index.ts';
import { DEFAULT_MODEL } from '../../../../core/src/contracts/default-model-constants.ts';
import { MEETING_PROMPT_LIMIT } from '../../../../core/src/contracts/project-import.ts';
import type { Prefs, ProviderInfo } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { fitEffort } from '../jobs-dialog/job-draft.ts';
import { findModel, modelFields } from '../jobs-dialog/model-fields.ts';
import { settingsTextArea, settingsToggle, stackedField } from '../settings-field.ts';
import type { ProjectImportDialogOptions } from './index.ts';
import { IMPORT_CLASS, MEETING_TEXT } from './project-import-dialog-constants.ts';

export type MeetingModels = { providers: ProviderInfo[]; defaults: Pick<Prefs, 'provider' | 'model' | 'effort'> };

export function meetingForm(
  options: ProjectImportDialogOptions,
  meeting: { uuid: string; title: string },
  signal: AbortSignal,
): HTMLElement {
  const { doc } = options;
  let draft = initialDraft(options.models);
  const root = createElement(doc, 'div', { className: IMPORT_CLASS.form });
  const prompt = settingsTextArea(doc, { label: MEETING_TEXT.label, maxLength: MEETING_PROMPT_LIMIT, rows: 7 });
  prompt.value = MEETING_TEXT.prompt;
  const button = createButton(doc, {
    ...{ className: IMPORT_CLASS.primaryButton, label: MEETING_TEXT.generate, title: MEETING_TEXT.hint },
    signal,
    onClick: () => {
      if (!draft.choice || button.disabled) return;

      button.disabled = true;
      void generate(
        options,
        { root, signal, render, title: meeting.title },
        {
          ...{ uuid: meeting.uuid, prompt: prompt.value.trim() },
          choice: { ...draft.choice, effort: draft.effort },
          saveChat: draft.saveChat,
        },
      );
    },
  });

  const validate = () => {
    button.disabled = !draft.choice || !prompt.value.trim();
  };

  prompt.addEventListener('input', validate, { signal });

  function render(error?: string): void {
    validate();
    setChildren(root, [
      options.prompts && promptButton(doc, options.prompts, 'meeting'),
      stackedField(doc, { label: MEETING_TEXT.label, hint: MEETING_TEXT.hint, control: prompt }),
      ...controls(options, draft, {
        signal,
        update: (change) => {
          draft = { ...draft, ...change };
          render();
        },
      }),
      error && error.length ? createStatusLine(doc, error, 'bad') : null,
      button,
    ]);
  }

  render();
  return root;
}

type Refresh = { signal: AbortSignal; render: (error?: string) => void };
type Draft = { choice: ModelChoice | null; effort: Effort; saveChat: boolean };

function initialDraft({ defaults, providers }: MeetingModels): Draft {
  const { provider, model } = defaults;
  const wanted = provider && model ? { provider, model } : DEFAULT_MODEL;
  const info = findModel(providers, wanted);
  return {
    choice: info ? wanted : null,
    effort: fitEffort(defaults.effort ?? 'auto', info?.model),
    saveChat: false,
  };
}

function controls(
  { doc, models: { providers } }: ProjectImportDialogOptions,
  draft: Draft,
  { signal, update }: { signal: AbortSignal; update: (change: Partial<Draft>) => void },
) {
  return [
    ...modelFields(doc, {
      providers,
      model: draft.choice,
      effort: draft.effort,
      unchosen: MEETING_TEXT.choose,
      pick: (picked, level) => {
        update({ choice: picked, effort: level });
      },
    }),
    settingsToggle(doc, {
      label: MEETING_TEXT.save,
      hint: MEETING_TEXT.saveHint,
      isOn: draft.saveChat,
      signal,
      onToggle: () => {
        update({ saveChat: !draft.saveChat });
      },
    }),
  ];
}

async function generate(
  { doc, project, port, openJournal }: ProjectImportDialogOptions,
  { root, signal, title, render }: Refresh & { root: HTMLElement; title: string },
  request: MeetingRequest,
): Promise<void> {
  setChildren(root, [createStatusLine(doc, MEETING_TEXT.running)]);

  try {
    const { answer, journal } = await port.generate(project.uuid, request);

    if (!signal.aborted) {
      setChildren(root, [
        createStatusLine(doc, MEETING_TEXT.done(title), 'good'),
        createElement(doc, 'pre', {
          className: IMPORT_CLASS.sample,
          text: journal ? answer.replace(` · [[${journal}]]`, '') : answer,
        }),
        journal
          ? createButton(doc, {
              className: IMPORT_CLASS.secondaryButton,
              label: MEETING_TEXT.journal,
              title: MEETING_TEXT.journal,
              signal,
              onClick: () => openJournal(journal),
            })
          : null,
      ]);
    }
  } catch (error) {
    if (!signal.aborted) render(error instanceof Error ? error.message : MEETING_TEXT.failed(title));

    port.notify(MEETING_TEXT.failed(title), true);
    return;
  }

  port.notify(MEETING_TEXT.done(title), false);
}
