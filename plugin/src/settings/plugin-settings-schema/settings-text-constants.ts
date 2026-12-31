/** A setting's name and the explanation under it. A heading may have no explanation. */
export type SettingText = readonly [title: string, description: string];

const COLOUR_HEADING_ABOUT = 'Use hex colours or leave blank for the default.';

export const SETTING_TEXT = {
  appearance: ['Panel layout and typography', ''],
  activityDetail: [
    'Activity detail',
    'Summary opens the current safe-action group and folds it when work moves on. Detailed shows every safe tool step. Raw reasoning is never shown.',
  ],
  appearanceFont: [
    'Chat font family',
    'Enter an installed font or CSS font stack, such as "IBM Plex Sans", sans-serif. Leave blank for the default.',
  ],
  appearanceSize: ['Chat font size (px)', '10–32. The default is 14.'],
  lightColours: ['Light mode colours', COLOUR_HEADING_ABOUT],
  lightBackground: ['Background', 'For example #f4f3ef.'],
  lightText: ['Text', 'For example #18181b.'],
  darkColours: ['Dark mode colours', COLOUR_HEADING_ABOUT],
  darkBackground: ['Background', 'For example #111111.'],
  darkText: ['Text', 'For example #f4f4f5.'],
  bridgeService: [
    'Bridge service',
    'A small background program on this computer that connects the panel to Claude, Codex, Ollama and API models. Browser-local models work without it. Start runs it for this session. Install adds it to your login.',
  ],
  helperApp: [
    'Logseq AI app',
    'The chat in its own small app, above every other app, shown and hidden with a shortcut from anywhere. The Bridge builds it from the official Electron release and keeps it running.',
  ],
  models: ['New chat defaults', ''],
  defaultModel: [
    'Default model',
    'New chats start on this model. In a chat, the list under the box changes that chat only.',
  ],
  defaultEffort: [
    'Default effort',
    'Choose the reasoning effort for new chats. Unsupported levels fall back to Auto. You can change effort in each chat.',
  ],
  noteSearchMode: [
    'What note search looks at',
    'Notes only: Qwen3, about 1.6 GB of memory. Best: Qwen3 for notes and EmbeddingGemma 2 for pictures, both kept loaded, about 1.8–2.3 GB. Light: EmbeddingGemma 2 for both, about 0.7 GB, but weaker at finding notes, mostly English ones. EmbeddingGemma 2 downloads 316 MB once. Pictures are images saved in your graph; they are read on this computer, about 1–2 seconds each, once. Banned words can’t be checked inside a picture. Each mode keeps its own index: after switching, press the build button in the Note search card above.',
  ],
  nativeModels: [
    'Browser-local Hugging Face models',
    'These models run in Logseq and never use the Bridge or a cloud model. Select a model to download and verify it. Enable note search to build a local index.',
  ],
  connectedApps: [
    'Connected apps',
    'What Claude Desktop, Claude Code and Codex may change through the Bridge. Ask shows a card in the panel. Even on Allow a card appears for web links and images, for pages made by a new link, for things the app cannot see, for tags and properties of the whole graph, and for "AI skills", "AI Projects" and "Instructions for the AI". An app can never remove #private.',
  ],
  aiMention: [
    '@ai in your notes',
    'Add @ai to a block or comment for a reply below it. Claude, Codex and Ollama can also change notes after you approve a card in the Inbox. Browser-local models only answer.',
  ],
  aiModel: [
    'Default @ai model',
    'Choose which model answers in your notes. Bridge models skip local-only notes and explain why in the Inbox. Choose Off to disable @ai.',
  ],
  memory: [
    'Chat memory',
    'Edit saved preferences, corrections and project details on the "AI Memory" page. Bridge models can use these memories in chat. Browser-local models do not use them.',
  ],
  summarizeCloud: [
    'Summarize cloud chats in AI chats memory',

    'Automatically saves the full chat and summary in Logseq. All Bridge models can read saved chats. Topic names go with each message when memory is on. Banned words stop saving. Turn both options off to stop background suggestions.',
  ],
  summarizeLocal: [
    'Summarize local and mixed chats too',

    'Local chats can quote private notes. Cloud models can read saved chats and a cloud memory model may summarize them.',
  ],
  memoryWords: [
    'Memory sent with each message',
    'Choose how many words to include from AI Memory. Only whole memories are sent. The model can open other topics by name. Off sends nothing.',
  ],
  memorySaving: [
    'Save memories',
    'Automatic saving works with skills, Logseq notes, web research and attachments. You can undo new memories. Choose Always ask to review every save. Deleting a memory always requires approval.',
  ],
  apiKeys: [
    'API keys',
    'Add a provider to the Model menu. API usage is billed separately from subscriptions. The Bridge stores keys in your system password store or, if unavailable, in a private file outside your graph.',
  ],
  mcpServers: [
    'MCP servers',
    'Let Bridge chats use tools of other services. Every call shows a card with the exact text before anything is sent. Add only servers you trust: they see what you approve. Add them from the + menu of a chat, by address (Streamable HTTP). Tokens and sign-ins are kept in your system password store or, if unavailable, in a private file outside your graph.',
  ],
  privacy: [
    'Privacy rules',
    'Local models can mark a page #private, ai-access:: local-only or ai-access:: none when you ask. Each one shows a card, and only you can undo it. If a note matches more than one list below, the strictest wins.',
  ],
  keyboard: [
    'Keyboard shortcuts',
    'Shortcuts apply in chat unless marked global. Use combinations like Cmd+Q, Cmd+Shift+J or Alt+1.',
  ],
  newChat: ['New chat', ''],
  microphone: ['Toggle microphone in current chat', ''],
  previousTab: ['Tab to the left', ''],
  nextTab: ['Tab to the right', ''],
  closeTab: ['Close tab', ''],
} as const satisfies Record<string, SettingText>;

/** Switches, whose title and description Logseq's schema takes as fields. */
export const TOGGLE_TEXT = {
  sourceDiversity: {
    title: 'Source diversity',
    description:
      'Prefer relevant notes from different pages and reduce repeated passages. Turn off to keep the original ranking.',
  },
  quickNoteSearch: {
    title: 'Quick note search',
    description:
      'Off, every piece of your notes gets an exact score. Turn on for a very large graph: a quick look then picks the closest 8,000 pieces, and only those are scored. In a test that took 35 instead of 90 milliseconds for 70,000 pieces and kept 99.6% of the best matches. The index stays as it is.',
  },
  aiTagEnabled: {
    title: 'Add #ai to blocks and pages',
    description:
      'Tag new pages and blocks the Bridge writes or edits. Nested blocks inherit the tag. Turning this off leaves existing tags in place.',
  },
  collapseFloatingActivity: {
    title: 'Collapse activity in floating chat',
    description: 'Start with task details hidden in the floating window. Click a task header to toggle details.',
  },
  collapseFullActivity: {
    title: 'Collapse activity in full chat',
    description: 'Start with task details hidden in the docked panel. Pending approvals stay visible.',
  },
  showTurnInspector: {
    title: 'Show Turn Inspector',
    description: 'Review model calls, tool steps and timing for each reply.',
  },
} as const;
