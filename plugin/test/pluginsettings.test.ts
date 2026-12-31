import { aiApprovalDefaults } from '../src/settings/approval-preferences.ts';
import { pluginSettingsSchema } from '../src/app/plugin-shell-settings/index.ts';
import {
  KRAKEN_LEVEL_CHOICES,
  krakenLevelChoice,
  levelOfChoice,
  LIMIT_KEYS,
  readWorkLimits,
} from '../../core/src/contracts/work-limits.ts';
import { caretAfterDigits, groupThousands, readTypedNumber } from '../src/chat/search-settings-dialog/number-input.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addPill,
  globalSchema,
  PRIVACY_KEY,
  privateIsOff,
  labelFor,
  OFF,
  pickFor,
  settingsChanges,
  shortLabel,
  effortForSetting,
  memoryAutoForSetting,
  memoryWordsForSetting,
  speechModelIdForSetting,
  movedVoiceRelease,
  speechReleaseDelayForSetting,
  VOICE_RELEASE_SETTINGS,
  VOICE_SETTING_KEY,
} from '../src/settings/plugin-settings-schema/index.ts';
import { aiTagNameForSetting, aiTagNameProblem } from '../src/settings/plugin-settings-schema/ai-tag-settings.ts';
import {
  maxPicturesForSettings,
  pictureLimitProblem,
} from '../src/settings/plugin-settings-schema/picture-limit-settings.ts';
import {
  bm25CutoffForSettings,
  filledScoreLimits,
  minScoresForSettings,
  scoreLimitProblem,
} from '../src/settings/plugin-settings-schema/score-limit-settings.ts';
import { COHERE_SPEECH_MODEL } from '../src/engine/speech/cohere-speech-constants.ts';
import { PARAKEET_SPEECH_MODEL } from '../src/engine/speech/speech-constants.ts';
import type { ProviderInfo } from '../src/contracts/plugin-contracts.ts';

const providers: ProviderInfo[] = [
  {
    id: 'claude',
    label: 'Claude (Pro, claude CLI)',
    locality: 'cloud',
    models: [
      { id: 'opus', label: 'Opus 5.5', efforts: ['auto'] },
      { id: 'sonnet', label: 'Sonnet 5.5', efforts: ['auto'] },
    ],
  },
  {
    id: 'native-huggingface',
    label: 'Browser-local Hugging Face',
    locality: 'local',
    models: [{ id: 'onnx-community/Qwen3.5-0.8B-ONNX', label: 'Qwen3.5 0.8B', efforts: ['off'] }],
  },
  {
    id: 'ollama',
    label: 'Ollama',
    locality: 'local',
    models: [{ id: 'gemma4:12b', label: 'gemma4:12b', efforts: ['auto'] }],
  },
  {
    id: 'codex',
    label: 'Codex',
    locality: 'cloud',
    models: [
      { id: 'gpt-5.6-sol', label: 'GPT-5.6-Sol', efforts: ['auto'] },
      { id: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', efforts: ['auto'] },
    ],
  },
  { id: 'echo', label: 'Echo (test)', locality: 'local', models: [{ id: 'echo', label: 'Echo', efforts: ['auto'] }] },
];

test('a label goes back to the model it came from', () => {
  assert.equal(shortLabel(providers[0] as ProviderInfo), 'Claude');
  assert.equal(labelFor(providers, { provider: 'claude', model: 'opus' }), 'Claude · Opus 5.5');
  assert.deepEqual(pickFor(providers, 'Ollama · gemma4:12b'), { provider: 'ollama', model: 'gemma4:12b' });
  assert.equal(pickFor(providers, 'Gone · Model'), null);
});

test('the lists start with Opus and leave the test provider out', () => {
  const schema = globalSchema(providers);
  const choices = schema.find((s) => s.key === 'defaultModel')?.enumChoices ?? [];
  assert.equal(choices[0], 'Claude · Opus 5.5');
  assert.ok(!choices.some((c) => c.includes('Echo')));
  const workerChoices = schema.find((s) => s.key === 'aiModel')?.enumChoices ?? [];
  assert.deepEqual(
    workerChoices,
    [
      'Browser-local Hugging Face · Qwen3.5 0.8B',
      'Claude · Opus (quick reply)',
      'Claude · Sonnet (quick reply)',
      'Codex · GPT-6.3-Astra',
      OFF,
    ],
    '@ai may use an Orchestrator model, or be off',
  );
  assert.equal(
    schema.find((s) => s.key === 'aiModel')?.default,
    'Browser-local Hugging Face · Qwen3.5 0.8B',
    'a local model by default',
  );
  const withoutLocal = globalSchema(providers.filter((provider) => provider.id !== 'native-huggingface')).find(
    (s) => s.key === 'aiModel',
  );
  assert.equal(withoutLocal?.default, OFF, 'with no local model installed, @ai starts off, never on a cloud model');
});

test('what a reply shows is set in the gear of its card, not on the settings page', () => {
  const keys = new Set(globalSchema([]).map((setting) => setting.key));
  const moved = ['activityDetail', 'showTurnInspector', 'collapseFloatingActivity', 'collapseFullActivity'];
  assert.deepEqual(
    [...moved, 'headingActivity'].filter((key) => keys.has(key)),
    [],
  );
});

test('native Qwen model actions have a persistent mounting heading even before a provider is ready', () => {
  const schema = globalSchema([]);
  assert.equal(
    schema.find((setting) => setting.key === 'nativeChatPrepared'),
    undefined,
  );
  assert.equal(
    schema.find((setting) => setting.key === 'nativeRagEnabled'),
    undefined,
  );
  assert.match(
    String(schema.find((setting) => setting.key === 'headingNativeQwen')?.description),
    /without the Orchestrator/i,
  );
});

test('appearance exposes typography and independent light and dark colours', () => {
  const schema = globalSchema([]);
  for (const key of [
    'appearanceFloatingFont',
    'appearanceFloatingSize',
    'appearanceFloatingLabelSize',
    'appearanceAppSize',
    'appearanceAppLabelSize',
    'appearanceFont',
    'appearanceSize',
    'appearanceLightBackground',
    'appearanceLightText',
    'appearanceDarkBackground',
    'appearanceDarkText',
  ]) {
    assert.equal(schema.find((setting) => setting.key === key)?.type, 'string', key);
  }
});

test('a pill goes on the list once', () => {
  assert.deepEqual(addPill(['#a'], ' Diary '), ['#a', 'Diary']);
  assert.deepEqual(addPill(['#a'], '#A'), ['#a']);
  assert.deepEqual(addPill(['#a'], '   '), ['#a']);
});

test('removing #private is pointed out, on either list that keeps it', () => {
  assert.equal(privateIsOff({ local: ['#private'], cloud: [], none: [] }), false);
  assert.equal(privateIsOff({ local: [], cloud: [], none: ['#Private'] }), false);
  assert.equal(privateIsOff({ local: [], cloud: ['#private'], none: [] }), true, 'the Cloud list keeps nothing back');
});

test('the privacy heading says what a rule does, with or without the orchestrator', () => {
  const schema = globalSchema([]);
  const i = schema.findIndex((s) => s.key === PRIVACY_KEY);
  assert.equal(schema[i]?.type, 'heading');
  assert.match(
    String(schema[i]?.description),
    /hidden from the models you tick: the block or page itself, and everything inside it/,
  );
  assert.equal(schema[i + 1]?.type, 'heading', 'the lists go right after it');
});

test('without the orchestrator there are no model lists, and the rest still shows', () => {
  const keys = globalSchema([]).map((s) => s.key);
  for (const k of ['defaultModel', 'aiModel']) assert.ok(!keys.includes(k), k);
  assert.ok(keys.includes('headingKeys'));
});

test('settings that nothing reads are gone from the page', () => {
  const keys = globalSchema(providers).map((s) => s.key);
  for (const k of [
    'consultModel',
    'noteSearchMode',
    'keyPrevTab',
    'autoWrites',
    'autoEdits',
    'autoDeletes',
    'apiTimeoutMinutes',
    'sandboxEnabled',
    'sandboxRequired',
    'sandboxOutside',
    'sandboxAutoAllow',
    'developerCommands',
  ]) {
    assert.ok(!keys.includes(k), k);
  }
});

test('@ai permissions follow effort and default to asking for every change', () => {
  const schema = globalSchema(providers);
  const start = schema.findIndex((item) => item.key === 'aiEffort') + 1;
  const switches = schema.slice(start, start + 3);
  assert.deepEqual(
    switches.map((item) => item.key),
    ['aiAutoWrites', 'aiAutoEdits', 'aiAutoDeletes'],
  );
  assert.ok(switches.every((item) => item.type === 'boolean' && item.default === false));
  assert.deepEqual(aiApprovalDefaults({}), { writes: false, edits: false, deletes: false });
  assert.deepEqual(aiApprovalDefaults({ aiAutoWrites: true }), { writes: true, edits: false, deletes: false });
});

test('@ai web search is offered only with Orchestrator models, and is off until you turn it on', () => {
  const web = globalSchema(providers).find((item) => item.key === 'aiWebSearch');
  assert.equal(web?.type, 'boolean');
  assert.equal(web?.default, false);
  assert.match(String(web?.description), /never search the web/);
  assert.equal(
    globalSchema(providers.filter((provider) => provider.id === 'native-huggingface')).some(
      (item) => item.key === 'aiWebSearch',
    ),
    false,
  );
});

const shown = { defaultModel: 'Claude · Opus 5.5', aiModel: 'Claude · Opus 5.5' };

test('only what you changed is passed on', () => {
  assert.deepEqual(settingsChanges(shown, shown, providers), {}, 'showing a value is no choice');
  assert.deepEqual(settingsChanges({ ...shown, defaultModel: 'Claude · Sonnet 5.5' }, shown, providers), {
    defaultModel: { provider: 'claude', model: 'sonnet' },
  });
});

test('a partial settings event changes nothing else', () => {
  // Logseq can report one changed field at a time. Missing fields mean "unchanged".
  assert.deepEqual(settingsChanges({ appearanceSize: '15' }, shown, providers), {});
});

test('@ai reads its model where it runs, so changing it is no settings change', () => {
  assert.deepEqual(settingsChanges({ ...shown, aiModel: OFF }, shown, providers), {});
  // Orchestrator models can change notes through Inbox cards (TESTING 4ei); browser-local ones only answer.
  const aiHeading = String(globalSchema(providers).find((item) => item.key === 'headingWorker')?.description);
  assert.match(aiHeading, /can also change notes/);
  assert.match(aiHeading, /card in the Inbox/);
  assert.match(aiHeading, /Browser-local models only answer/);
  assert.equal(globalSchema(providers).find((item) => item.key === 'aiModel')?.title, 'Default @ai model');
  assert.equal(globalSchema(providers).find((item) => item.key === 'aiWebSearch')?.title, '@ai web search');
});

test('default effort: a settings choice after Default model, Auto first, read back as an effort', () => {
  const schema = globalSchema(providers);
  const keys = schema.map((item) => item.key);
  assert.equal(keys.indexOf('aiEffort'), keys.indexOf('aiModel') + 1);
  const aiEffort = schema.find((item) => item.key === 'aiEffort');
  assert.equal(aiEffort?.default, 'Auto');
  assert.deepEqual(aiEffort?.enumChoices, schema.find((item) => item.key === 'defaultEffort')?.enumChoices);
  assert.equal(keys.indexOf('defaultEffort'), keys.indexOf('defaultModel') + 1);
  const effort = schema.find((item) => item.key === 'defaultEffort');
  assert.deepEqual(effort?.enumChoices, ['Auto', 'Off', 'Low', 'Medium', 'High', 'Extra high', 'Max']);
  assert.equal(effort?.default, 'Auto');
  assert.equal(effortForSetting('High'), 'high');
  assert.equal(effortForSetting('Extra high'), 'xhigh');
  assert.equal(effortForSetting(undefined), 'auto');
  assert.equal(effortForSetting('nonsense'), 'auto');
});

test('memory sent with each message: an Orchestrator setting, 1,000 words unless changed, Off sends none', () => {
  const memory = globalSchema(providers).find((item) => item.key === 'memoryWords');
  assert.deepEqual(memory?.enumChoices, ['Off', '250 words', '500 words', '1,000 words', '2,000 words']);
  assert.equal(memory?.default, '1,000 words');
  assert.equal(memoryWordsForSetting('Off'), 0);
  assert.equal(memoryWordsForSetting('2,000 words'), 2000);
  assert.equal(memoryWordsForSetting(undefined), 1000);
  // Only Orchestrator models use memory, so without them the choice isn't shown.
  assert.equal(
    globalSchema(providers.filter((provider) => provider.id === 'native-huggingface')).some(
      (item) => item.key === 'memoryWords',
    ),
    false,
  );
});

test('memories are saved automatically unless you choose to be asked', () => {
  const saving = globalSchema(providers).find((item) => item.key === 'memorySaving');
  assert.deepEqual(saving?.enumChoices, ['Automatically', 'Always ask']);
  assert.equal(saving?.default, 'Automatically');
  assert.equal(memoryAutoForSetting('Automatically'), true);
  assert.equal(memoryAutoForSetting(undefined), true);
  assert.equal(memoryAutoForSetting('Always ask'), false);
});

test('the voice settings list both models, describe their languages and memory, and default safely', () => {
  const schema = globalSchema([]);
  const model = schema.find((item) => item.key === VOICE_SETTING_KEY.model);
  assert.deepEqual(model?.enumChoices, [PARAKEET_SPEECH_MODEL.label, COHERE_SPEECH_MODEL.label]);
  assert.equal(model?.default, PARAKEET_SPEECH_MODEL.label);
  const release = schema.find((item) => item.key === VOICE_SETTING_KEY.release);
  assert.deepEqual(
    release?.enumChoices,
    VOICE_RELEASE_SETTINGS.map((option) => option.choice),
  );
  assert.equal(release?.default, 'After 5 minutes');
  assert.match(String(release?.description), /0\.9 GB.*0\.6 GB.*loads it again/u);
  const keys = schema.map(({ key }) => key);
  assert.equal(keys.indexOf(VOICE_SETTING_KEY.model), keys.indexOf(VOICE_SETTING_KEY.heading) + 1);
  assert.equal(speechModelIdForSetting(COHERE_SPEECH_MODEL.label), COHERE_SPEECH_MODEL.id);
  assert.equal(speechModelIdForSetting(undefined), PARAKEET_SPEECH_MODEL.id);
  assert.equal(speechModelIdForSetting('Whisper'), PARAKEET_SPEECH_MODEL.id, 'an unknown name falls back');
  assert.equal(speechReleaseDelayForSetting('Right after each dictation'), 0);
  assert.equal(speechReleaseDelayForSetting('After 15 minutes'), 900_000);
  assert.equal(speechReleaseDelayForSetting('Keep it loaded'), null);
  assert.equal(speechReleaseDelayForSetting(undefined), 300_000);
  const moved = (choice: string) => movedVoiceRelease({ voiceInputRelease: choice })?.voiceInputKeepFor;
  assert.equal(moved('After 1 minute'), 'After 5 minutes', 'the older default follows the new one');
  assert.equal(moved('Keep it loaded'), 'Keep it loaded', 'a choice stays');
  assert.equal(movedVoiceRelease({ voiceInputRelease: null }), null, 'moved once');
});

test('limits and timeouts finish settings with and without an orchestrator', () => {
  for (const available of [providers, []]) {
    const fields = globalSchema(available);
    const start = fields.findIndex((field) => field.key === 'headingWorkLimits');
    assert.ok(start > 0);
    assert.equal(fields.at(-1)?.key, 'resourceWarningGB');
    assert.equal(fields.find((field) => field.key === 'stopAtApiTimeout')?.default, false);
    assert.equal(fields.find((field) => field.key === 'queueSize')?.default, 0);
  }
});

test('settings expose each work limit once except controls moved to Search', () => {
  for (const available of [providers, []]) {
    const settings = pluginSettingsSchema(available);
    const sections = new Map<string, string>();
    let heading = '';
    for (const item of settings) {
      assert.ok(!sections.has(item.key), item.key);
      if (item.type === 'heading') heading = item.key;
      sections.set(item.key, heading);
    }
    for (const key of LIMIT_KEYS) {
      assert.equal(sections.has(key), key !== 'chatAnswersPerSearch' && !key.startsWith('kraken'), key);
    }
    assert.equal(sections.get('orchestratorToken'), 'headingOrchestrator');
    assert.equal(sections.get('panelSide'), 'headingAppearance');
    assert.equal(sections.get('appearanceFont'), 'headingAppearance');
    assert.equal(sections.get('queueSize'), 'headingWorkLimits');
    assert.equal(sections.get('attachedPercent'), 'headingContextLimits');
    assert.equal(sections.get('stopAtApiTimeout'), 'headingApiLimits');
    assert.equal(sections.get('retryAttempts'), 'headingConnectionLimits');
    assert.equal(sections.get('resourceWarningGB'), 'headingResources');
    assert.equal(sections.has('headingWorker'), available.length > 0);
  }
});

test('every Kraken level comes back from the list as it was saved, and the report needs a whole number', () => {
  for (const choice of KRAKEN_LEVEL_CHOICES) {
    assert.equal(krakenLevelChoice(readWorkLimits({ krakenLevelsUp: choice }).krakenLevelsUp), choice);
    assert.equal(krakenLevelChoice(levelOfChoice(choice)), choice);
  }

  assert.equal(readTypedNumber('reportTokens', '0'), 0);
  assert.equal(readTypedNumber('reportTokens', '25000'), 25_000);
  for (const written of ['100 000', '100\u00A0000', '100,000'])
    assert.equal(readTypedNumber('reportTokens', written), 100_000, written);
  assert.equal(readTypedNumber('reportTokens', ''), 0);
  assert.equal(readTypedNumber('pictures', ''), null);
  for (const wrong of ['-1', '1.5', '1,5', 'many']) assert.equal(readTypedNumber('reportTokens', wrong), null, wrong);
  assert.equal(readTypedNumber('notes', '30'), 30);
  assert.equal(readTypedNumber('notes', '31'), null, 'more than one search may bring');
});

test('the report length shows its thousands apart, and the cursor stays behind the same digit', () => {
  const shown = [
    ['0', '0'],
    ['999', '999'],
    ['1000', '1 000'],
    ['1 0000', '10 000'],
    ['100,000', '100 000'],
    ['1234567', '1 234 567'],
    ['-5', '-5'],
    ['1,5', '1,5'],
    ['', ''],
  ] as const;
  for (const [typed, expected] of shown) assert.equal(groupThousands(typed), expected, typed);

  assert.equal(caretAfterDigits('10 000', 0), 0);
  assert.equal(caretAfterDigits('10 000', 2), 2);
  assert.equal(caretAfterDigits('10 000', 3), 4);
  assert.equal(caretAfterDigits('10 000', 5), 6);
});

test('all three chat approval switches are available offline and start off', () => {
  for (const available of [providers, []]) {
    const fields = globalSchema(available);
    const start = fields.findIndex(({ key }) => key === 'headingChatApprovals');
    assert.ok(start >= 0);
    assert.deepEqual(
      fields.slice(start + 1, start + 4).map((field) => [field.key, field.type, field.default]),
      [
        ['chatAutoWrites', 'boolean', false],
        ['chatAutoEdits', 'boolean', false],
        ['chatAutoDeletes', 'boolean', false],
      ],
    );
  }
});

test('automatic #ai tagging is on by default even before providers load', () => {
  for (const available of [providers, []]) {
    const field = globalSchema(available).find((item) => item.key === 'aiTagEnabled');
    assert.equal(field?.type, 'boolean');
    assert.equal(field?.default, true);
  }
});

test('automatic internet image previews require explicit opt-in', () => {
  const toggle = globalSchema([]).find((item) => item.key === 'allowInternetImages');
  assert.equal(toggle?.default, false);
  assert.equal(toggle?.type, 'boolean');
});

test('source diversity is off by default, also before model settings load', () => {
  const toggle = globalSchema([]).find((item) => item.key === 'preferDifferentPages');
  assert.equal(toggle?.default, false);
  assert.equal(toggle?.type, 'boolean');
});

test('Search results defaults to fusion on and source diversity off', () => {
  const settings = globalSchema([]);
  const start = settings.findIndex((item) => item.key === 'headingSearchResults');
  assert.ok(start >= 0);
  assert.deepEqual(
    settings.slice(start + 1, start + 3).map(({ key, default: value }) => [key, value]),
    [
      ['rrf', true],
      ['preferDifferentPages', false],
    ],
  );
  assert.equal(settings[start + 3]?.key, 'headingLexical');
});

test('the score limits show the numbers that count', () => {
  const settingOf = (key: string) => globalSchema([]).find((item) => item.key === key);
  assert.deepEqual(
    ['headingNoteSearch', 'scoreLimitGemmaAutomatic', 'scoreLimitGemmaRequested'].map((key) => settingOf(key)?.title),
    ['Note search (RAG)', 'Similarity threshold: automatic notes', "Similarity threshold: model's own searches"],
  );
  assert.deepEqual(
    ['scoreLimitGemmaAutomatic', 'scoreLimitGemmaRequested'].map((key) => settingOf(key)?.default),
    ['0.69', '0.69'],
  );
  assert.deepEqual(filledScoreLimits({ scoreLimitGemmaAutomatic: ' ', scoreLimitGemmaRequested: '0.5' }), {
    scoreLimitGemmaAutomatic: '0.69',
    scoreLimitBm25: '0.30',
  });
  assert.deepEqual(
    filledScoreLimits({ scoreLimitGemmaAutomatic: '0', scoreLimitGemmaRequested: 'high', scoreLimitBm25: '0.4' }),
    {},
  );
});

test('the BM25F cutoff beside the Gemma thresholds supports zero and decimal commas', () => {
  const schema = globalSchema([]);
  const index = schema.findIndex((item) => item.key === 'scoreLimitGemmaAutomatic');
  assert.equal(schema[index + 1]?.key, 'scoreLimitBm25');
  assert.equal(schema[index + 1]?.default, '0.30');
  assert.equal(bm25CutoffForSettings({ scoreLimitBm25: '0' }), 0);
  assert.equal(bm25CutoffForSettings({ scoreLimitBm25: '0,45' }), 0.45);
  assert.equal(bm25CutoffForSettings({ scoreLimitBm25: '1.5' }), 0.3);
  assert.ok(scoreLimitProblem({ scoreLimitBm25: '1.5' }));
});

test('a score limit of your own counts for its kind of search only', () => {
  assert.deepEqual(minScoresForSettings({}), { automatic: 0.69, requested: 0.69 });
  assert.deepEqual(minScoresForSettings({ scoreLimitGemmaAutomatic: '0.55' }), { automatic: 0.55, requested: 0.69 });
  assert.equal(minScoresForSettings({ scoreLimitGemmaRequested: ' 0,3 ' }).requested, 0.3, 'a decimal comma');
  assert.equal(minScoresForSettings({ scoreLimitGemmaRequested: '0' }).requested, 0, '0 lets every note in');
});

test('an unusable score limit is reported, and the recommended one counts', () => {
  for (const typed of ['45', '-0.1', 'high', '0.4.5']) {
    const settings = { scoreLimitGemmaAutomatic: typed };
    assert.equal(minScoresForSettings(settings).automatic, 0.69, typed);
    assert.ok(scoreLimitProblem(settings)?.includes(typed), typed);
  }
  for (const typed of ['', '  ', '0', '1', '0.5', '0,5']) {
    assert.equal(scoreLimitProblem({ scoreLimitGemmaRequested: typed }), null, typed);
  }
  assert.equal(scoreLimitProblem({}), null);
});

test('the number of pictures is a whole number without a maximum, and 10 when it is not set', () => {
  assert.equal(globalSchema([]).find((item) => item.key === 'maxFoundPictures')?.default, 10);
  for (const typed of [undefined, null, '', -1, 2.5, 'many']) {
    assert.equal(maxPicturesForSettings({ maxFoundPictures: typed }), 10, String(typed));
  }
  for (const typed of [0, 3, 500, '7']) {
    assert.equal(maxPicturesForSettings({ maxFoundPictures: typed }), Number(typed));
    assert.equal(pictureLimitProblem({ maxFoundPictures: typed }), null);
  }
  assert.equal(pictureLimitProblem({ maxFoundPictures: '' }), null);
  assert.ok(pictureLimitProblem({ maxFoundPictures: -1 })?.includes('-1'));
});

test('the AI tag can be any single word that has no other job', () => {
  assert.equal(aiTagNameForSetting(undefined), 'ai');
  assert.equal(aiTagNameForSetting('  '), 'ai');
  assert.equal(aiTagNameForSetting('#Claude'), 'Claude');
  assert.equal(aiTagNameForSetting('ШІ'), 'ШІ');
  for (const typed of ['private', '#Private', 'job', 'two words', '[[page]]']) {
    assert.equal(aiTagNameForSetting(typed), null, typed);
    assert.ok(aiTagNameProblem(typed), typed);
  }
});

test('the choice of a system prompt is the first thing on the settings page', () => {
  for (const available of [providers, []]) {
    assert.deepEqual(
      pluginSettingsSchema(available)
        .slice(0, 2)
        .map(({ key }) => key),
      ['headingSystemPrompt', 'headingOrchestrator'],
    );
  }
});

test('the Orchestrator and the app start with a warning about running outside the plugin', () => {
  const schema = pluginSettingsSchema(providers);
  for (const key of ['headingOrchestrator', 'headingHelperApp']) {
    assert.match(
      String(schema.find((item) => item.key === key)?.description),
      /^\*\*WARNING:\*\* .*outside the plugin/u,
    );
  }
});

test('personal details and archived chats have separate settings and Logseq pages', () => {
  const schema = globalSchema(providers);
  const section = (key: string) => {
    const index = schema.findIndex((item) => item.key === key);
    assert.ok(index >= 0);
    return schema.slice(0, index).findLast((item) => item.type === 'heading');
  };
  for (const key of ['memorySaving', 'memoryWords', 'memoryLimit']) {
    assert.equal(section(key)?.title, 'Personal memory');
    assert.match(section(key)?.description ?? '', /"AI Memory"/);
  }
  for (const key of ['summarizeCloud', 'summarizeLocal', 'deleteChatArchive']) {
    assert.equal(section(key)?.title, 'Chats memory');
    assert.match(section(key)?.description ?? '', /"AI chats memory"/);
  }
});

test('goal controls are specific to Claude Code and default to twenty runs', () => {
  const schema = globalSchema(providers);
  const headings = schema.filter((item) => item.type === 'heading').map((item) => item.key);
  assert.ok(headings.includes('headingClaudeGoal'));
  assert.ok(!headings.includes('headingKraken'));
  const runs = schema.find((item) => item.key === 'claudeGoalRuns');
  assert.equal(runs?.type, 'number');
  assert.equal(runs?.default, 20);
  assert.equal(schema.find((item) => item.key === 'claudeGoalCriteria')?.inputAs, 'textarea');
  assert.equal(schema.find((item) => item.key === 'claudeGoalFinish')?.default, 'Full goal verified');
  assert.equal(schema.find((item) => item.key === 'claudeGoalReport')?.default, 'Every run');
  assert.equal(
    globalSchema(providers.filter((provider) => provider.id !== 'claude')).some((item) =>
      item.key.startsWith('claudeGoal'),
    ),
    false,
  );
});

test('Codex Fast is opt-in after @ai effort when priority is available', () => {
  assert.ok(!globalSchema(providers).some((s) => s.key === 'aiCodexFast'));
  const list = structuredClone(providers);
  list.find((p) => p.id === 'codex')!.models[1]!.supportsFast = true;
  const schema = globalSchema(list);
  const fast = schema[schema.findIndex((s) => s.key === 'aiEffort') + 1];
  assert.equal(fast?.key, 'aiCodexFast');
  assert.equal(fast?.default, false);
});
