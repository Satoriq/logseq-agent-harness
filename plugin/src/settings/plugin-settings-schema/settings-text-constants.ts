/** A setting's name and the explanation under it. A heading may have no explanation. */
export type SettingText = readonly [title: string, description: string];

const COLOUR_HEADING_ABOUT = 'Use hex colours or leave blank for the default.';

export const SETTING_TEXT = {
  appearance: ['Panel and text', ''],
  appearanceFont: [
    'Docked chat font',
    'Enter an installed font or CSS font stack, such as "IBM Plex Sans", sans-serif. Leave blank for the default.',
  ],
  appearanceFloatingFont: [
    'Floating chat font',
    'Applies to floating chat, pop-out windows and the Logseq AI app. Leave blank to use the docked chat font.',
  ],
  appearanceFloatingSize: [
    'Floating modal font size (px)',
    'Chat text inside the floating panel in Logseq. Enter 10–32. The default is 13.',
  ],
  appearanceFloatingLabelSize: ['Floating modal tabs (px)', 'Label size in the tabs. Enter 10–18. The default is 11.'],
  appearanceAppLabelSize: [
    'Logseq AI app tabs (px)',
    'Label size of the tabs in the app and pop-out window. Enter 10–18. The default is 13.5.',
  ],
  appearanceAppSize: [
    'Logseq AI app font size (px)',
    'Chat text in the separate app and pop-out window. Enter 10–32. The default is 14.',
  ],
  appearanceSize: ['Docked chat font size (px)', '10–32. The default is 14.'],
  lightColours: ['Colours in light mode', COLOUR_HEADING_ABOUT],
  lightBackground: ['Background', 'For example #f4f3ef.'],
  lightText: ['Text', 'For example #18181b.'],
  darkColours: ['Colours in dark mode', COLOUR_HEADING_ABOUT],
  darkBackground: ['Background', 'For example #111111.'],
  darkText: ['Text', 'For example #f4f4f5.'],
  systemPrompt: [
    'System prompt',
    'How the AI works with you: in chats, @ai replies and jobs. For Claude, Codex, Ollama and API models. Browser-local models have a short prompt of their own.',
  ],
  orchestratorService: [
    'Orchestrator service',
    '**WARNING:** the Orchestrator is a separate server that runs outside the plugin sandbox, like any other program you run on this computer. It uses about 50–80 MB of memory.\n\nA small background program on this computer that connects the panel to Claude, Codex, Ollama and API models. Browser-local models work without it. Start runs it for this session. Install adds it to your login.',
  ],
  helperApp: [
    'Logseq AI app',
    '**WARNING:** this is a separate program that runs outside the plugin sandbox, like any other program you run on this computer. It uses about 150 MB of memory.\n\nThe chat in its own small app, above every other app, shown and hidden with a shortcut from anywhere. The Orchestrator builds it from the official Electron release and keeps it running.',
  ],
  models: ['New chats', ''],
  defaultModel: [
    'Default model',
    'New chats start on this model. In a chat, the list under the box changes that chat only.',
  ],
  defaultEffort: [
    'Default effort',
    'Choose the reasoning effort for new chats. Unsupported levels fall back to Auto. You can change effort in each chat.',
  ],
  nativeModels: [
    'Chat models on this computer',
    'These models run inside Logseq, without the Orchestrator. Tick one to download it from Hugging Face and add it to the Model menu; after that it works offline. Untick it to delete its files.',
  ],
  noteSearch: [
    'Note search (RAG)',
    'Finds notes by meaning, so "burnout" also finds "exhausted at work". A note, chat summary, question or AI answer must meet the minimum relevance score to appear in a search by meaning. The search can return fewer results than the limit. EmbeddingGemma 2 does the work on this computer: 316 MB to download once, and about 0.7 GB of memory while it is loaded.',
  ],
  searchResults: ['Search results', 'How notes found by meaning are chosen when many of them fit.'],
  internetImages: [
    'Internet images',
    'Sites receive your IP address and the requested URL, which could contain private text.',
  ],
  allowInternetImages: [
    'Allow image previews from the internet',
    'Automatically load HTTPS images in all chat replies. When off, you can still allow individual images, replies or chats.',
  ],
  preferDifferentPages: [
    'Prefer notes from different pages',
    'Shows fewer passages that say the same thing. Off keeps the plain order by score.',
  ],
  voice: [
    'Voice input',
    'The mic in the chat turns speech into text on this computer; nothing is sent until you press Send. Tick a model to download it, then choose below which one the mic uses.',
  ],
  voiceModel: [
    'Model the mic uses',
    'It has to be ticked above. The Logseq AI app keeps a voice model of its own and always uses Parakeet Ultra.',
  ],
  voiceRelease: [
    "Free the voice model's memory",
    'How long the voice model stays in memory after you dictate. Freeing it gives back about 0.9 GB (Parakeet Ultra) or 0.6 GB (Nano), but the next dictation loads it again: about 3–4 seconds, up to 20 the first time after a restart. Loading starts when you press the mic, so most of it happens while you speak.',
  ],
  connectedApps: [
    'Connected apps',
    'Let your other AI apps use your notes through the Orchestrator. They get the notes that cloud models may read. An app that is connected to a whole graph also reads your saved AI Memory and past chats. An app that is connected to a project finds the past chats that you pick there. Each graph is connected by itself and has its own name in the app, such as logseq-Demo.\n\nClaude Code is connected per project, and Codex can be too: choose + → Project…, pick the project, then Connect Claude Code… or Connect Codex…. That makes a key for this project and this app only. Run the shown command once, for Claude Code in the folder of your repo. The VS Code extension then has the connection in that folder too. Your privacy rules count for every note it asks for, and Disconnect cancels the key at once.\n\nThe switches below set what these apps may change without a card in the panel. Some changes always show one: web links and images, pages made by a new link, things the app cannot see, tags and properties of the whole graph, the pages "AI skills" and "AI Projects", and the AI instructions of a project. An app can never remove #private.',
  ],
  chatApprovals: [
    'Changes made in chats',
    'What Orchestrator models may change in your notes without a card. Counts for every chat. A change with a warning always shows one, and edits and deletes wait 2 seconds so you can stop them. Browser-local chats always ask.',
  ],
  aiTag: ['Tag on AI-written notes', 'Use a dedicated tag to find notes the AI added.'],
  aiTagEnabled: [
    'Tag what the AI writes',
    'Orchestrator models tag new pages and top-level blocks. Child blocks inherit the tag. Turning this off keeps existing tags.',
  ],
  aiTagName: [
    'Tag name',
    'Enter one word, with or without #. Only new notes get the new tag. Reserve it for AI writing because @ai and jobs ignore notes with this tag.',
  ],
  aiMention: [
    '@ai in your notes',
    'Add @ai to a block or comment to get a reply below it. Claude and Codex see only your question. Browser-local models only answer.\n\nOllama can also change notes. Approve each card in the Inbox or allow specific changes below. #job tasks have separate permissions.',
  ],
  aiCodexFast: [
    'Codex Fast for @ai',
    'Priority processing uses more of your Codex quota. Automatic and other providers stay at standard speed.',
  ],
  aiEffort: [
    'Default @ai effort',
    'Orchestrator models use Auto if they don’t support your choice. Browser-local models ignore this setting.',
  ],
  aiModel: [
    'Default @ai model',
    'Choose Off to disable @ai. Orchestrator models skip local-only notes and explain why in the Inbox.',
  ],
  memory: [
    'Personal memory',
    'Orchestrator models use details from "AI Memory" in future chats. You can edit this Logseq page directly. Browser-local models don’t use it.',
  ],
  memorySaving: [
    'Saving personal details',
    '**Automatically** saves details after reading notes, skills, web pages or attachments. The AI asks first if it changed notes or used other tools, including MCP servers.\n\n**Always ask** lets you review each detail before saving.\n\nYou can undo saves. Deleting a memory always requires approval.',
  ],
  memoryWords: [
    'Memory per message',
    'Choose a word limit for whole entries from "AI Memory". More words use more tokens. The AI can look up other topics by name. Choose Off to skip this context.',
  ],
  memoryLimit: [
    'Word limit for shortening suggestions',
    'When “AI Memory” exceeds this many words, the selected model drafts a shorter version in the background. It only sees entries allowed by your privacy rules. You review the changes before they replace those entries. Choose Off to stop suggestions.',
  ],
  chatMemory: [
    'Chats memory',
    'The Logseq page "AI chats memory" stores transcripts and summaries of finished Orchestrator chats. Orchestrator models can look up past conversations there. Saved chats can also lead to suggestions for personal memory. Chats with banned words are skipped and you get a warning.',
  ],
  summarizeCloud: [
    'Save chats that use only cloud models',
    'Save the transcript and summary when a cloud-only chat ends. Turn off both chat-saving options to stop automatic archiving and personal memory suggestions from finished chats.',
  ],
  summarizeLocal: [
    'WARNING, DANGER, ACHTUNG, ATTENTION — Save chats that use local models',
    'DON’T EVER ENABLE THIS SETTING UNLESS YOU KNOW WHAT YOU’RE DOING.\n\nANY PRIVATE NOTES A LOCAL MODEL INCLUDES IN A SAVED CHAT CAN LEAK TO CLOUD MODELS. IF YOU CHOOSE CLAUDE FOR SUMMARIES, CLAUDE WILL READ THOSE MESSAGES.\n\nThis saves transcripts and summaries of both local-only chats and chats that mix local and cloud models. Cloud models can read saved chats even if a local model writes the summary.',
  ],
  deleteChatArchive: [
    'Delete the saved copy with the chat',
    'When you delete an Orchestrator chat in the plugin, also remove its summary and transcript from "AI chats memory". Uninstalling the plugin leaves saved chats in Logseq.',
  ],
  memoryModel: [
    'Model for chat summaries and personal memory suggestions',
    'This model summarizes saved chats and suggests updates to “AI Memory”. Both use your quota. If you pick a specific model, it may receive messages from chats with other providers.\n\nSaved on “AI chats memory” in this order — **Chat title → Summary → Full chat**. Expand “Full chat” to read the messages.',
  ],
  apiKeys: [
    'API keys',
    '**WARNING: API support is pre-alpha. We can’t guarantee your privacy or that API features will work correctly.**\n\nAdd a provider to the Model menu. API usage is billed separately from subscriptions. The Orchestrator stores keys in your system password store or, if unavailable, in a private file outside your graph.',
  ],
  mcpServers: [
    'MCP servers',
    'Let Orchestrator chats use tools of other services. Every call shows a card with the exact text before anything is sent. Add only servers you trust: they see what you approve. Add them from the + menu of a chat, by address (Streamable HTTP). Tokens and sign-ins are kept in your system password store or, if unavailable, in a private file outside your graph.',
  ],
  privacy: [
    'Privacy rules',
    'What a rule matches is hidden from the models you tick: the block or page itself, and everything inside it. If several rules match a note, the strictest wins.',
  ],
  keyboard: [
    'Keyboard shortcuts',
    'Press Record, then the keys. The first two shortcuts work across apps with the Logseq AI app running. Chat shortcuts only act inside the panel. Cmd/Ctrl+W and Cmd/Ctrl+Q are reserved for the focused plugin, even when chat is hidden. Use the app menu to close or quit Logseq.',
  ],
  aiWebSearch: [
    '@ai web search',
    'Available for supported Orchestrator models. Claude and Codex skip search for quick replies. Browser-local models never search the web.',
  ],
} as const satisfies Record<string, SettingText>;
