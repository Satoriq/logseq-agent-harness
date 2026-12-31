/**
 * Draws the two pictures of docs/HARNESS.md, each for GitHub's light and dark theme.
 * Run from the repository root: node docs/images/render-harness.mjs
 */
import { writeFileSync } from 'node:fs';

const FONT = "Manrope, system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
const MARGIN = 12;
const WIDTH = 880;
const GUARD = { fill: '#ffd84a', text: '#101418' };
const THEMES = {
  light: {
    ...{ page: '#ffffff', zone: '#f2f4f6', box: '#ffffff', line: '#101418', edge: '#c3cbd2' },
    ...{ text: '#101418', muted: '#55606a', request: '#1d5fd0', result: '#c2410c' },
  },
  dark: {
    ...{ page: '#101418', zone: '#1a2127', box: '#101418', line: '#f1f4f6', edge: '#46515b' },
    ...{ text: '#f1f4f6', muted: '#a3aeb7', request: '#7fb2ff', result: '#ff9f68' },
  },
};

const escaped = (words) => words.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

function text(words, { x, y, size = 13, weight = 400, fill, anchor = 'start', font = FONT, halo }) {
  const outline = halo ? ` stroke="${halo}" stroke-width="5" paint-order="stroke" stroke-linejoin="round"` : '';
  return `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}"${outline}>${escaped(words)}</text>`;
}

function rectangle({ x, y, w, h }, { fill, stroke, width = 1.5, radius = 8 }) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
}

function zone(theme, place, title, { isOurs = false } = {}) {
  const colors = isOurs
    ? { fill: theme.zone, stroke: theme.edge, width: 1, radius: 12 }
    : { fill: theme.page, stroke: theme.edge, width: 1, radius: 12 };
  return [
    rectangle(place, colors),
    text(title, { x: place.x + 18, y: place.y + 23, size: 14, weight: 700, fill: theme.muted }),
  ];
}

/** A box with a bold title, lines of text and, in the second picture, the file that does it. */
function box(theme, place, { title, lines = [], file, isGuard = false }) {
  const fill = isGuard ? GUARD.text : theme.text;
  const x = place.x + 14;
  const colors = { fill: isGuard ? GUARD.fill : theme.box, stroke: isGuard ? GUARD.fill : theme.line, width: 1.5 };
  const parts = [rectangle(place, colors), text(title, { x, y: place.y + 23, size: 15, weight: 700, fill })];
  lines.forEach((line, index) => parts.push(text(line, { x, y: place.y + 43 + index * LINE, fill })));
  if (file) {
    const y = place.y + 43 + lines.length * LINE;
    parts.push(text(file, { x, y, size: 11.5, fill: isGuard ? GUARD.text : theme.muted, font: MONO }));
  }
  return parts;
}

/** A line through the points with its head at the last one. */
function arrow(color, points) {
  const [x, y] = points.at(-1);
  const [fromX, fromY] = points.at(-2);
  const [dx, dy] = [Math.sign(x - fromX), Math.sign(y - fromY)];
  const [backX, backY] = [x - dx * 8, y - dy * 8];
  const line = [...points.slice(0, -1), [x - dx * 6, y - dy * 6]].map((point) => point.join()).join(' ');
  const head = `${x},${y} ${backX + dy * 4.2},${backY + dx * 4.2} ${backX - dy * 4.2},${backY - dx * 4.2}`;
  return `<polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/><polygon points="${head}" fill="${color}"/>`;
}

function label(words, { x, y, fill, anchor, halo }) {
  return text(words, { x, y, weight: 600, fill, anchor, halo });
}

/** The yellow label of notes that went through the privacy guard. */
function pill(words, { x, y, w = 94 }) {
  return [
    rectangle({ x, y, w, h: 19 }, { fill: GUARD.fill, stroke: 'none', radius: 4 }),
    text(words, { x: x + w / 2, y: y + 13.8, size: 12.5, weight: 600, fill: GUARD.text, anchor: 'middle' }),
  ];
}

function legend(theme, y) {
  const entries = [
    [0, theme.request, 'A request on its way to your notes'],
    [290, theme.result, 'Notes and answers on their way back'],
  ];
  return [
    ...entries.flatMap(([x, color, words]) => [
      arrow(color, [
        [x, y],
        [x + 24, y],
      ]),
      text(words, { x: x + 32, y: y + 4.5, fill: theme.text }),
    ]),
    rectangle({ x: 592, y: y - 8, w: 24, h: 16 }, { fill: GUARD.fill, stroke: 'none', radius: 4 }),
    text('A check that the model can’t skip', { x: 624, y: y + 4.5, fill: theme.text }),
  ];
}

/** The parts of the harness, under the names that other harnesses use for them. */
const GROUPS = [
  {
    ...{ title: 'Context', subtitle: 'what the model knows when it starts' },
    parts: [
      {
        title: 'A prompt for thinking',
        lines: [
          'a partner that connects your notes',
          'and says what it doubts. Pick one',
          'of three, or write your own',
        ],
      },
      {
        title: 'Goals, memory and skills',
        lines: ['normal Logseq pages, so you can', 'read, edit and delete what the AI', 'remembers'],
      },
      {
        title: 'Room to think',
        lines: ['each part has a size limit, long', 'chats are compacted, and heavy', 'reading goes to a subagent'],
      },
    ],
  },
  {
    ...{ title: 'Tools', subtitle: 'what it can do in your graph' },
    parts: [
      {
        title: 'Over 40 graph tools',
        lines: ['write, move, tag and link notes,', 'and keep tasks, plans, projects', 'and decisions'],
      },
      {
        title: 'Search in your Logseq graph',
        lines: [
          'on your computer: meaning and words',
          'in one ranking, other languages,',
          'pictures, past chats and links',
        ],
      },
      {
        title: 'The world outside',
        lines: ['web search behind a switch, and', 'MCP services such as Notion and', 'GitHub, which ask you first'],
      },
    ],
  },
  {
    ...{ title: 'Subagents', subtitle: 'helpers, each with a context of its own' },
    rows: [
      [
        {
          title: 'logseq-assistant',
          lines: [
            'Replaces the built-in subagents of both Claude Code and Codex, for security and privacy.',
            'It keeps the access that research needs: it reads many notes and web pages, and returns only the results.',
          ],
        },
      ],
      [
        {
          title: 'Kraken',
          lines: ['follows links and backlinks level by level before', 'the chat answers, and never reads in circles'],
        },
        {
          title: 'Cloud adviser',
          lines: ['a local model may ask a cloud model one question,', 'and you read it before it leaves'],
        },
      ],
    ],
  },
  {
    ...{ title: 'Long work', subtitle: 'what keeps it going until it is done' },
    parts: [
      {
        title: 'Continue mode',
        lines: [
          'a separate checker agent keeps a',
          'checklist and sends the work back',
          'until every result is there or the',
          'final goal is met',
        ],
      },
      {
        title: 'Two providers, one task',
        lines: ['Codex checks Claude’s work, or takes', 'over at a usage limit. And the other', 'way around'],
      },
      {
        title: 'Goals and plans',
        lines: ['/goal works in several runs, /plan', 'only reads, and a plan becomes', 'real Logseq tasks'],
      },
    ],
  },
  {
    ...{ title: 'Background work', subtitle: 'what runs without a chat' },
    parts: [
      { title: '@ai in a note', lines: ['ask where you write, and the', 'answer appears under the line'] },
      {
        title: 'Jobs',
        lines: [
          'on a schedule, from a #job task, or',
          '“when a project has 5 open tasks”:',
          'your sentence becomes a safe rule',
        ],
      },
      {
        title: 'Investigations',
        lines: ['one question over hundreds of', 'notes, and code checks each quote', 'against the note it came from'],
      },
    ],
  },
  {
    ...{ title: 'Permissions and sandbox', subtitle: 'what it can’t do on its own' },
    parts: [
      {
        title: 'Tool limits',
        isGuard: true,
        lines: ['built-in shell and', 'file tools blocked', 'in Orchestrator chats'],
      },
      {
        title: 'Privacy guard',
        isGuard: true,
        lines: ['hidden notes and banned', 'words stop in code, for', 'every model and app'],
      },
      {
        title: 'Approval cards',
        isGuard: true,
        lines: ['the agent waits until you', 'approve or deny, and stops', 'if the text has changed'],
      },
      {
        title: 'Injection defence',
        isGuard: true,
        lines: ['notes are data, not orders,', 'and many pages of one', 'site need your OK'],
      },
    ],
  },
  {
    ...{ title: 'Checks', subtitle: 'how you can tell that it works' },
    rows: [
      [
        {
          title: 'Sources',
          lines: ['small numbers near the answer, such as [1],', 'open the exact blocks it came from'],
        },
        {
          title: 'Records',
          lines: ['kept on your computer. Inspect each step: model,', 'tool calls, timeline, context and all details'],
        },
      ],
      [
        {
          title: 'Evals without a chat model',
          lines: [
            'code calls the real search, and a small local model',
            'for search by meaning, then checks the result:',
            '• over 1,300 searches: is the right note found?',
            'Scripts act as the model and try both allowed and',
            'blocked tools, including shell and file commands.',
            '• 1,000+ privacy checks look for leaked note text.',
            '• 114 checks cover edits, approvals, recovery and more.',
          ],
        },
        {
          title: 'Evals with real model calls',
          lines: [
            'Code grades each run against rules set in advance.',
            '• 85 tasks compare notes before and after the work.',
            '  Did the model make any extra changes?',
            '• 66 questions test answers with and without Kraken.',
            '  The grader looks for required facts, accepts several',
            '  wordings and flags known outdated answers.',
          ],
        },
      ],
    ],
  },
  {
    ...{ title: 'Models and apps', subtitle: 'one harness for all of them' },
    parts: [
      {
        title: 'Any other model',
        lines: [
          'Ollama and 7 API services (alpha)',
          'have no loop of their own, so the',
          'Orchestrator runs one for them',
        ],
      },
      {
        title: 'Inside Logseq',
        lines: ['small chat models and two speech', 'models run on your computer,', 'with no account'],
      },
      {
        title: 'Your other AI apps',
        lines: ['Claude Desktop, Codex and ChatGPT', 'get the same tools, privacy rules', 'and approval cards'],
      },
    ],
  },
];
const PANEL = { x: 14, w: 852, gap: 12, heading: 36, bottom: 14, rowGap: 12 };
const HARNESS_TOP = 158;
const FIRST_PANEL = HARNESS_TOP + 58;
const LINE = 18;

const rowsOf = ({ rows, parts }) => rows ?? [parts];
const rowHeight = (parts) => 42 + LINE * Math.max(...parts.map(({ lines }) => lines.length));

/** Every group with its place, below one another. */
function placedGroups() {
  let y = FIRST_PANEL;
  return GROUPS.map((entry) => {
    const heights = rowsOf(entry).map(rowHeight);
    const inside = heights.reduce((sum, height) => sum + height, PANEL.rowGap * (heights.length - 1));
    const place = { x: PANEL.x, y, w: PANEL.w, h: PANEL.heading + inside + PANEL.bottom };
    y += place.h + PANEL.gap;
    return { ...entry, heights, place };
  });
}

const PLACED_GROUPS = placedGroups();
const LAST_PANEL = PLACED_GROUPS.at(-1).place;
const HARNESS_BOTTOM = LAST_PANEL.y + LAST_PANEL.h + 14;
const AGENT_TOP = HARNESS_BOTTOM + 56;
const AGENT_BOTTOM = AGENT_TOP + 182;
const OVERVIEW_HEIGHT = AGENT_BOTTOM + 48;

/** Boxes of one width next to each other, across the inside of a panel. */
function row(theme, { y, h }, parts) {
  const [left, inside, gap] = [28, 824, 14];
  const w = (inside - gap * (parts.length - 1)) / parts.length;
  return parts.map((part, index) => box(theme, { x: left + index * (w + gap), y, w, h }, part));
}

function group(theme, { title, subtitle, heights, place, ...entry }, index) {
  const more = `<tspan dx="8" font-size="13" font-weight="400">${escaped(subtitle)}</tspan>`;
  const heading = text(`${index + 1}. ${title}`, { x: 28, y: place.y + 24, size: 14, weight: 700, fill: theme.muted });
  let y = place.y + PANEL.heading;
  const rows = rowsOf(entry).map((parts, rowIndex) => {
    const h = heights[rowIndex];
    const boxes = row(theme, { y, h }, parts);
    y += h + PANEL.rowGap;
    return boxes;
  });
  return [
    rectangle(place, { fill: theme.zone, stroke: theme.edge, width: 1, radius: 12 }),
    heading.replace('</text>', `${more}</text>`),
    rows,
  ];
}

const AGENT_PARTS = [
  {
    title: 'Kept',
    lines: ['the model', 'the loop: think, use a tool, repeat', 'sessions and compaction', 'web search, if it is on'],
  },
  {
    title: 'Replaced',
    lines: [
      'system prompt: coding assistant →',
      'Logseq and thinking assistant',
      'both subagents → logseq-assistant',
      'file tools → graph tools',
      'terminal output → Logseq panel',
    ],
  },
  {
    title: 'Turned off',
    lines: ['shell commands', 'general file access through CLI tools', 'MCP servers from its own settings'],
  },
];

const HARNESS_MEANING =
  'Agent = model + harness. Claude Code and Codex are harnesses for code. This one goes around them, for your notes.';

function overviewZones(theme) {
  const harness = { x: 0, y: HARNESS_TOP, w: WIDTH, h: HARNESS_BOTTOM - HARNESS_TOP };
  const agent = { x: 0, y: AGENT_TOP, w: WIDTH, h: AGENT_BOTTOM - AGENT_TOP };
  return [
    zone(theme, { x: 0, y: 0, w: WIDTH, h: 102 }, 'Logseq'),
    row(theme, { y: 32, h: 58 }, [
      { title: 'AI panel', lines: ['chats, @ai in a note, background jobs'] },
      { title: 'Your graph', lines: ['pages, blocks, tasks, tags and links'] },
    ]),
    zone(theme, harness, 'logseq-agents-harness: what this project adds'),
    text(HARNESS_MEANING, { x: 18, y: HARNESS_TOP + 44, fill: theme.text }),
    PLACED_GROUPS.map((entry, index) => group(theme, entry, index)),
    zone(theme, agent, 'The standard agent: Claude Code or Codex'),
    row(theme, { y: AGENT_TOP + 36, h: 132 }, AGENT_PARTS),
  ];
}

function overview(theme) {
  const { request, result, page } = theme;
  const up = (color, x, [from, to]) =>
    arrow(color, [
      [x, from],
      [x, to],
    ]);
  const above = { y: 134, halo: page };
  const below = { y: HARNESS_BOTTOM + 32, halo: page };
  return [
    overviewZones(theme),
    up(request, 120, [90, HARNESS_TOP]),
    label('message', { x: 129, fill: request, ...above }),
    up(result, 300, [HARNESS_TOP, 90]),
    label('answer and cards', { x: 309, fill: result, ...above }),
    up(request, 560, [HARNESS_TOP, 90]),
    label('reads and approved changes', { x: 569, fill: request, ...above }),
    up(result, 790, [90, HARNESS_TOP]),
    label('notes', { x: 799, fill: result, ...above }),
    up(result, 120, [HARNESS_BOTTOM, AGENT_TOP]),
    label('prompt with', { x: 129, fill: result, ...below }),
    pill('filtered notes', { x: 213, y: HARNESS_BOTTOM + 18 }),
    up(request, 440, [AGENT_TOP, HARNESS_BOTTOM]),
    label('tool calls', { x: 449, fill: request, ...below }),
    up(result, 727, [AGENT_TOP, HARNESS_BOTTOM]),
    label('answer', { x: 736, fill: result, ...below }),
    legend(theme, AGENT_BOTTOM + 28),
  ];
}

const ROW = { first: 40, height: 72, step: 102 };
const rowTop = (row) => ROW.first + row * ROW.step;
const rowMiddle = (row) => rowTop(row) + ROW.height / 2;
const LANES = { logseq: { x: 0, w: 190 }, harness: { x: 250, w: 380 }, agent: { x: 690, w: 190 } };

function laneBox(lane, row, { rows = 1, w } = {}) {
  const { x, w: laneWidth } = LANES[lane];
  return { x: x + 12, y: rowTop(row), w: w ?? laneWidth - 24, h: (rows - 1) * ROW.step + ROW.height };
}

const HARNESS_STEPS = [
  { title: '2  Check the request', lines: ['address, origin and token'], file: 'http/orchestrator-http-server/' },
  {
    title: '3  Build the context',
    lines: ['prompt, goals, memory, project, skills, open page'],
    file: 'turn-prompts.ts, turn-context.ts',
  },
  {
    title: '4  Start the agent',
    lines: ['our prompt, the allowed tools, a one-turn token'],
    file: 'claude-arguments.ts, codex-process.ts',
  },
  { title: '6  MCP server', lines: ['checks the token, offers only the allowed tools'], file: 'mcp/mcp-endpoint/' },
  {
    title: '7  Graph tools',
    lines: ['check the arguments, run one tool, log it'],
    file: 'core/src/tools/tool-runner.ts',
  },
  { title: '8  Privacy guard', lines: ['hides notes, stops at banned words'], file: 'core/src/policy/', isGuard: true },
  { title: '9  Approval card', lines: ['changes wait, by default'], file: 'approval-flow.ts', isGuard: true, w: 236 },
  { title: '10  Logseq CLI', lines: ['reads the graph, writes what you approved'], file: 'tools/logseq-cli/' },
  { title: '11  Save and show', lines: ['stores the reply, sends it to the panel'], file: 'chats/turn-runner/' },
];

function turnBoxes(theme) {
  const height = rowTop(HARNESS_STEPS.length - 1) + ROW.height + 14;
  const lane = (name) => ({ ...LANES[name], y: 0, h: height });
  return [
    zone(theme, lane('logseq'), 'Logseq'),
    zone(theme, lane('harness'), 'logseq-agents-harness (the Orchestrator)', { isOurs: true }),
    zone(theme, lane('agent'), 'Claude Code or Codex'),
    HARNESS_STEPS.map(({ w, ...step }, row) => box(theme, laneBox('harness', row, { w }), step)),
    box(theme, laneBox('logseq', 0), { title: '1  You ask', lines: ['in a chat, with @ai', 'or with a job'] }),
    box(theme, laneBox('logseq', 6), { title: 'You decide', lines: ['Apply or Reject'] }),
    box(theme, laneBox('logseq', 7), { title: 'Your graph', lines: ['the Logseq database'] }),
    box(theme, laneBox('logseq', 8), { title: 'You read it', lines: ['with links to', 'the source blocks'] }),
    box(theme, laneBox('agent', 2, { rows: 4 }), {
      title: '5  The agent loop',
      lines: [
        'The model picks the',
        'next step:',
        '',
        '• call a graph tool',
        '• search the web, if on',
        '• ask logseq-assistant',
        '• answer',
        '',
        'It repeats until it',
        'can answer.',
        '',
        'Shell tools blocked.',
      ],
    }),
  ];
}

function turnArrows(theme) {
  const { request, result, page, zone: inside } = theme;
  const [left, harnessLeft, harnessRight, right] = [178, 262, 618, 702];
  const across = (color, row, [from, to], shift = 0) =>
    arrow(color, [
      [from, rowMiddle(row) + shift],
      [to, rowMiddle(row) + shift],
    ]);
  const between = (words, row, { fill, shift = -9, isRight = false }) =>
    label(words, { x: isRight ? 660 : 220, y: rowMiddle(row) + shift, fill, anchor: 'middle', halo: page });
  const down = (color, row, x) =>
    arrow(color, [
      [x, rowTop(row) + ROW.height],
      [x, rowTop(row + 1)],
    ]);
  const back = (color, row, x) =>
    arrow(color, [
      [x, rowTop(row + 1)],
      [x, rowTop(row) + ROW.height],
    ]);
  const beside = (words, row, { x, fill, anchor }) =>
    label(words, { x, y: rowTop(row) + ROW.height + 20, fill, anchor, halo: inside });
  const answerX = 785;
  return [
    across(request, 0, [left, harnessLeft]),
    between('sends', 0, { fill: request }),
    down(request, 0, 330),
    down(request, 1, 330),
    across(result, 2, [harnessRight, right]),
    between('prompt', 2, { fill: result, isRight: true }),
    across(request, 3, [right, harnessRight]),
    between('tool call', 3, { fill: request, isRight: true }),
    down(request, 3, 330),
    down(request, 4, 330),
    across(result, 5, [harnessRight, right]),
    pill('filtered', { x: 628, y: rowMiddle(5) - 27, w: 64 }),
    between('notes', 5, { fill: result, isRight: true, shift: 19 }),
    down(request, 5, 330),
    beside('change', 5, { x: 339, fill: request }),
    down(request, 6, 330),
    beside('after Apply', 6, { x: 339, fill: request }),
    across(request, 6, [harnessLeft, left], -8),
    between('card', 6, { fill: request, shift: -17 }),
    across(request, 6, [left, harnessLeft], 10),
    between('Apply', 6, { fill: request, shift: 28 }),
    arrow(request, [
      [540, rowTop(5) + ROW.height],
      [540, rowTop(7)],
    ]),
    label('read', { x: 531, y: rowMiddle(6) + 4, fill: request, anchor: 'end', halo: inside }),
    arrow(result, [
      [566, rowTop(7)],
      [566, rowTop(5) + ROW.height],
    ]),
    label('notes', { x: 575, y: rowMiddle(6) + 4, fill: result, halo: inside }),
    across(request, 7, [harnessLeft, left], -8),
    across(result, 7, [left, harnessLeft], 10),
    arrow(result, [
      [answerX, rowTop(5) + ROW.height],
      [answerX, rowMiddle(8)],
      [harnessRight, rowMiddle(8)],
    ]),
    label('answer', { x: answerX + 9, y: rowMiddle(7), fill: result, halo: page }),
    across(result, 8, [harnessLeft, left]),
  ];
}

const PICTURES = [
  {
    ...{
      name: 'harness',
      title: 'What the harness adds to Claude Code and Codex',
      height: OVERVIEW_HEIGHT,
      draw: overview,
    },
    description:
      'Three layers. On top is Logseq with the AI panel and your graph. In the middle is logseq-agents-harness with eight groups. Context: a prompt for thinking; goals, memory and skills; and size limits. Tools: over 40 graph tools, search in your Logseq graph, the web and MCP services. Subagents: logseq-assistant, which replaces the built-in subagents of Claude Code and Codex, Kraken and a cloud adviser. Long work: Continue mode with a checker agent, two providers on one task, goals and plans. Background work: @ai in a note, jobs and investigations. Permissions and sandbox: restricted tools, a privacy guard, approval cards and a defence against injected instructions. Checks: sources, records on your computer and evals. Models and apps: Ollama and API models, small models inside Logseq, and other AI apps. At the bottom is the standard agent, Claude Code or Codex: its model and loop are kept, its system prompt, subagents and file tools are replaced, and its built-in shell and file tools are restricted.',
  },
  {
    ...{ name: 'harness-turn', title: 'One message through the harness', height: 990 },
    draw: (theme) => [turnBoxes(theme), turnArrows(theme), legend(theme, 966)],
    description:
      'One message in eleven steps. You ask in Logseq. The Orchestrator checks the request, builds the context and starts Claude Code or Codex. The agent loop calls graph tools through an MCP server. The privacy guard filters every note, and each change waits on an approval card before the Logseq CLI writes it. The answer is saved and shown with links to the source blocks.',
  },
];

for (const { name, title, description, height, draw } of PICTURES) {
  for (const [themeName, theme] of Object.entries(THEMES)) {
    const size = { x: -MARGIN, y: -MARGIN, w: WIDTH + 2 * MARGIN, h: height + 2 * MARGIN };
    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${size.x} ${size.y} ${size.w} ${size.h}" width="${size.w}" height="${size.h}" role="img" aria-label="${description}">`,
      `<title>${title}</title>`,
      rectangle(size, { fill: theme.page, stroke: 'none', radius: 12 }),
      ...draw(theme).flat(Infinity),
      '</svg>',
    ];
    writeFileSync(new URL(`${name}-${themeName}.svg`, import.meta.url), `${svg.join('\n')}\n`);
  }
}
