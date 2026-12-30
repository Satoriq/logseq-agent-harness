import type { ProviderInfo } from '../../contracts/plugin-contracts.ts';
import {
  AGENT_CONTEXTS,
  AGENT_RESULTS,
  agentSearchSettings,
  copySearchLimits,
  SEARCH_RANGE,
} from '../../../../core/src/contracts/search-settings.ts';
import type { SearchSettings, SearchSwitchKey } from '../../../../core/src/contracts/search-settings.ts';
import { KRAKEN_LEVEL_CHOICES, krakenLevelChoice, levelOfChoice } from '../../../../core/src/contracts/work-limits.ts';
import { createElement } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import type { WebSearchState } from '../model-controls/model-controls-view.ts';
import { section } from '../jobs-dialog/form-fields.ts';
import { promptButton, type PromptPort } from '../mode-prompt.ts';
import { settingsChoice, settingsField, settingsToggle } from '../settings-field.ts';
import { cutoffField } from './cutoff-field.ts';
import { createNumberInput, groupThousands } from './number-input.ts';
import {
  FILTER_TEXT,
  AGENT_CONTEXT_TEXT,
  AGENT_RESULT_TEXT,
  SEARCH_LEVEL_TEXT,
  SEARCH_NUMBER_TEXT,
  SEARCH_SETTINGS_CLASS,
  SEARCH_SETTINGS_TEXT,
  SEARCH_SWITCH_TEXT,
} from './search-settings-dialog-constants.ts';

const TEXT = SEARCH_SETTINGS_TEXT;

export type SearchFieldContext = {
  providers: readonly ProviderInfo[];
  doc: Document;
  signal: AbortSignal;
  settings: SearchSettings;
  currentSettings: () => SearchSettings;
  limitsOpen: boolean;
  web: WebSearchState;
  setWeb: (enabled: boolean) => void;
  prompts: PromptPort | null;
  /** Takes over what is typed. The box stays as it is. */
  typed: (patch: Partial<SearchSettings>) => void;
  /** Changes the settings and draws the fields again. */
  change: (patch: Partial<SearchSettings>) => void;
  reject: (problem: string) => void;
};

function numberField(form: SearchFieldContext, key: keyof typeof SEARCH_NUMBER_TEXT): HTMLElement {
  const { doc, signal, settings, typed, reject } = form;
  const { label, hint } = SEARCH_NUMBER_TEXT[key];
  const { min, max } = SEARCH_RANGE[key];
  const control = createNumberInput(doc, {
    ...{ key, label, value: settings[key], signal },
    onNumber: (value) => typed({ [key]: value }),
    onRejected: () => reject(TEXT.wrongNumber(label, groupThousands(String(min)), groupThousands(String(max)))),
  });
  return settingsField(doc, { label, hint, control });
}

function levelField({ doc, settings, change }: SearchFieldContext, key: keyof typeof SEARCH_LEVEL_TEXT): HTMLElement {
  const shown = krakenLevelChoice(settings[key]);
  return settingsChoice(doc, {
    ...SEARCH_LEVEL_TEXT[key],
    ...{ shown, value: shown },
    rows: () =>
      KRAKEN_LEVEL_CHOICES.map((choice): MenuRow => ({
        ...{ kind: 'item', label: choice, value: choice, on: choice === shown },
        pick: () => change({ [key]: levelOfChoice(choice) }),
      })),
  });
}

function switchField({ doc, signal, settings, change }: SearchFieldContext, key: SearchSwitchKey): HTMLElement {
  return settingsToggle(doc, {
    ...SEARCH_SWITCH_TEXT[key],
    ...{ isOn: settings[key], signal },
    onToggle: () => change({ [key]: !settings[key] }),
  });
}

function contextField({ doc, settings, change }: SearchFieldContext): HTMLElement {
  const { label, hint, options } = AGENT_CONTEXT_TEXT;
  const value = settings.agentContext;
  return settingsChoice(doc, {
    ...{ label, hint, shown: options[value], value },
    rows: () =>
      AGENT_CONTEXTS.map((choice): MenuRow => ({
        ...{ kind: 'item', label: options[choice], value: choice, on: choice === value },
        pick: () => change({ agentContext: choice }),
      })),
  });
}

function resultField({ doc, settings, change }: SearchFieldContext): HTMLElement {
  const { label, hint, options } = AGENT_RESULT_TEXT;
  const value = settings.agentResult;
  return settingsChoice(doc, {
    ...{ label, hint, shown: options[value], value },
    rows: () =>
      AGENT_RESULTS.map((choice): MenuRow => ({
        ...{ kind: 'item', label: options[choice], value: choice, on: choice === value },
        pick: () => change({ agentResult: choice }),
      })),
  });
}

/** What only counts while the agent searches. */
function agentFields(form: SearchFieldContext): (HTMLElement | false | null)[] {
  const { doc, settings, prompts } = form;
  if (!settings.agent) return [];

  return [
    !settings.agentLimits && switchField(form, 'agentWeb'),
    contextField(form),
    settings.agentContext === 'chat' && numberField(form, 'chatSummaryPercent'),
    resultField(form),
    numberField(form, settings.agentResult === 'summary' ? 'summaryTokens' : 'reportTokens'),
    prompts && promptButton(doc, prompts, 'kraken'),
    settingsToggle(doc, {
      label: TEXT.separateLimits,
      hint: settings.agentLimits ? TEXT.customLimits : TEXT.inheritLimits,
      isOn: !!settings.agentLimits,
      signal: form.signal,
      onToggle: () =>
        form.change({ agentLimits: settings.agentLimits ? undefined : copySearchLimits(form.currentSettings()) }),
    }),
    settings.agentLimits ? agentLimitsPanel(form) : null,
  ];
}

function agentLimitsPanel(form: SearchFieldContext): HTMLDetailsElement {
  const { doc } = form;
  // Number inputs stay mounted while typing. Merge with the most recent values from all the other fields.
  const patchLimits = (patch: Partial<SearchSettings>) => ({
    agentLimits: copySearchLimits({ ...agentSearchSettings(form.currentSettings()), ...patch }),
  });
  const fields = limitFields(
    {
      ...form,
      settings: agentSearchSettings(form.settings),
      typed: (patch) => form.typed(patchLimits(patch)),
      change: (patch) => form.change(patchLimits(patch)),
    },
    switchField(form, 'agentWeb'),
    true,
  );
  const panel = createElement(doc, 'details', {
    className: SEARCH_SETTINGS_CLASS.agentLimits,
    children: [createElement(doc, 'summary', { text: TEXT.agentLimits }), ...fields],
  });
  panel.open = form.limitsOpen;
  return panel;
}

function limitFields(form: SearchFieldContext, webToggle: HTMLElement, agent = false): HTMLElement[] {
  const { doc } = form;
  return [
    section(doc, TEXT.notes, [
      numberField(form, 'passes'),
      numberField(form, 'rephrasings'),
      createStatusLine(doc, TEXT.guidance),
      numberField(form, 'searches'),
      ...(agent ? [] : [switchField(form, 'rrf')]),
      numberField(form, 'hybridWords'),
      cutoffField(form, 'bm25Cutoff'),
      numberField(form, 'hybridVectors'),
      cutoffField(form, 'gemmaCutoff'),
      numberField(form, 'pictures'),
      numberField(form, 'chatAnswers'),
      numberField(form, 'wordSearches'),
      numberField(form, 'wordResults'),
    ]),
    section(doc, TEXT.links, [
      createStatusLine(doc, TEXT.linkGuidance),
      levelField(form, 'levelsUp'),
      levelField(form, 'levelsDown'),
    ]),
    section(doc, TEXT.web, [webToggle, numberField(form, 'webSearches'), numberField(form, 'webPages')]),
  ];
}

function filterOptions({ settings, providers }: SearchFieldContext) {
  const models = providers.flatMap((provider) =>
    provider.models.map((model) => ({
      provider: provider.id,
      model,
      label: `${provider.label} · ${model.label}`,
    })),
  );
  const current = models.find(
    (entry) => entry.provider === settings.filterProvider && entry.model.id === settings.filterModel,
  );
  const fallback = FILTER_TEXT.modelLabels.get(settings.filterModel) ?? settings.filterModel;
  const efforts = current?.model.efforts.length ? current.model.efforts : (['auto'] as const);
  return { models, current, efforts, fallback };
}

function filterFields(form: SearchFieldContext): HTMLElement[] {
  const { doc, settings, change } = form;
  if (!settings.filterResults) return [];

  const { models, current, efforts, fallback } = filterOptions(form);
  return [
    numberField(form, 'filterThreshold'),
    settingsChoice(doc, {
      label: FILTER_TEXT.model,
      hint: FILTER_TEXT.modelHint,
      shown: current?.label ?? `${fallback} (${FILTER_TEXT.unavailable})`,
      value: settings.filterModel,
      rows: () =>
        models.map((entry): MenuRow => ({
          kind: 'item',
          label: entry.label,
          value: JSON.stringify([entry.provider, entry.model.id]),
          on: entry === current,
          pick: () =>
            change({
              filterProvider: entry.provider,
              filterModel: entry.model.id,
              filterEffort: entry.model.efforts.includes(settings.filterEffort)
                ? settings.filterEffort
                : (entry.model.efforts[0] ?? 'auto'),
            }),
        })),
    }),
    settingsChoice(doc, {
      label: FILTER_TEXT.effort,
      hint: FILTER_TEXT.effortHint,
      shown: settings.filterEffort,
      value: settings.filterEffort,
      rows: () =>
        efforts.map((value): MenuRow => ({
          kind: 'item',
          label: value,
          value,
          on: value === settings.filterEffort,
          pick: () => change({ filterEffort: value }),
        })),
    }),
  ];
}

export function searchFields(form: SearchFieldContext): HTMLElement[] {
  const { doc } = form;
  const webToggle = settingsToggle(doc, {
    label: TEXT.webSearch,
    hint: form.web.isAvailable ? TEXT.webGuidance : form.web.title,
    isOn: form.web.isOn,
    disabled: !form.web.isAvailable,
    signal: form.signal,
    onToggle: () => form.setWeb(!form.web.isOn),
  });
  return [
    section(doc, FILTER_TEXT.title, [
      switchField(form, 'filterResults'),
      ...filterFields(form),
      form.prompts && promptButton(doc, form.prompts, 'filter'),
    ]),
    ...limitFields(form, webToggle),
    section(doc, TEXT.agent, [switchField(form, 'agent'), ...agentFields(form)]),
  ];
}
