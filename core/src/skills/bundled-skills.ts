import type { SkillSummary } from '../contracts/skills.ts';

/** Skills that ship with the plugin. Each instruction is one line, and one block on the user's page. */
export type BundledSkill = SkillSummary & { instructions: readonly string[] };

/** No live brackets here: on the user's page they would become a link to a page of that name. */
const EVIDENCE: readonly string[] = [
  'Place a citation right after each factual claim. Cite a block you read with its real UUID in double round brackets, and a page with its title in double square brackets.',
  'Cite the numbered notes that are attached to the message as [N1], [N2] and so on. Never use these numbers for the results of tools.',
  'Cite a web source you were allowed to open as a Markdown link with its real address. Keep the contents of notes private.',
  'Keep observations, inferences and unknowns apart. Never invent a citation or treat an analogy as evidence.',
];

const MEETING_SKILL: BundledSkill = {
  uuid: '5b0c6d5e-3a61-4c0b-9d0f-7d1f5f0c9a27',
  name: 'Meeting notes to tasks',
  description: 'Finds the latest meeting notes and makes tasks from them in the right project.',
  instructions: [
    'If my message has meeting notes in it, or a page or file with them is attached, use those.',
    'If not, find my newest meeting notes: look in the latest journal days, on pages about meetings, and under “Meetings” of this chat’s project. Start your answer with the note you used and its date.',
    'List the decisions first, one line each.',
    'Then make one task for each thing someone has to do. Add who does it and by when only if the notes say so.',
    'Put the tasks where I say. If I do not say, use the project that the meeting is about: this chat’s project, or the project that the notes name. If more than one fits, or none does, ask me before you write anything.',
    'Look at the tasks that are there already, and do not add one twice. Link each new task to the note it comes from.',
    'Do not invent tasks, people or dates. List what is unclear as questions at the end.',
  ],
};

/** Ways to look into a question. Their names also show that a page has the bundled skills on it. */
const RESEARCH_SKILLS: readonly BundledSkill[] = [
  {
    uuid: 'bef76223-cc64-4991-98ee-419994848e35',
    name: 'Analogical search',
    description: 'Find a solution from another field that shares the same constraints.',
    instructions: [
      'Describe the goal, constraint, failure and feedback loop in domain-neutral terms.',
      'Search for the original problem and two different processes with that structure using different vocabulary.',
      'Prefer relevant examples from distinct areas.',
      'Map each source to the target step by step.',
      'Explain where the analogy breaks and propose one cheap test of the transfer.',
      ...EVIDENCE,
    ],
  },
  {
    uuid: '8883566d-28bb-490d-ad2f-1c241c1469a7',
    name: 'Investigate this page',
    description: 'Trace the current page through references, disagreements and changes over time.',
    instructions: [
      'Use the attached or explicitly named page.',
      'If its identity is unclear, ask which page to investigate.',
      'Read missing sections, relevant backlinks and linked sources within the requested scope.',
      'Compare earlier and later accounts.',
      'Separate journal dates, actual event dates and edits.',
      'Summarize the main question, decisions, contrary evidence and the next unresolved question.',
      ...EVIDENCE,
    ],
  },
  {
    uuid: 'fc096c97-a225-410b-9235-9785f4fc898b',
    name: 'Evidence-backed investigation',
    description: 'Check each claim against sources and show clickable references.',
    instructions: [
      'Break the question into testable claims.',
      'Search for support and counterexamples under alternative interpretations.',
      'Inspect the original passages and their dates, reusing material already provided.',
      'Request include_ids where available.',
      'For each claim show the evidence for and against it, confidence, and what could change the conclusion.',
      'Identify gaps in coverage.',
      ...EVIDENCE,
    ],
  },
  {
    uuid: '8245a3a7-b5ff-4a35-ba27-048758e70829',
    name: 'Competing mechanisms',
    description: 'Compare rival explanations and find observations that distinguish them.',
    instructions: [
      'Define the observed effect.',
      'Develop at least two plausible causal chains plus a measurement or selection explanation.',
      'For each, derive a distinct prediction and look for disconfirming observations, including earlier periods.',
      'Compare predictions with the notes.',
      'Identify the observation that would best distinguish the remaining explanations.',
      ...EVIDENCE,
    ],
  },
  {
    uuid: 'ada76e7c-6ac0-497e-9718-afe7332583d3',
    name: 'Experiment design',
    description: 'Turn an idea into a small test with an explicit decision rule.',
    instructions: [
      'Describe the hypothesis and strongest alternative.',
      'Use prior attempts to choose a baseline, comparison, variable to change, metric, time window and relevant confounders.',
      'State predicted outcomes under each explanation.',
      'Propose a low-cost reversible pilot, stopping conditions and a decision rule including inconclusive results.',
      'Mark assumptions and missing data.',
      'Do not run the experiment.',
      ...EVIDENCE,
    ],
  },
  {
    uuid: '33d78706-74f9-41d3-9f4b-43620f388520',
    name: 'Argument map',
    description: 'Show which notes support a claim and which speak against it.',
    instructions: [
      'Take the claim or question from the message or the attached page; ask if there is none.',
      'If argument_map is available, call it first to see the links that exist already.',
      'Then search for notes that support the claim and, just as hard, for notes that speak against it.',
      'Read each passage before you judge it.',
      'Give the claim, the evidence for it, the evidence against it and the open questions, and say which evidence is weak.',
      'Show the map as a mermaid flowchart, with "supports" and "opposes" on the arrows and a few words of each note in the boxes.',
      `If link_notes is available, offer to save the links between the user's own notes with its "relation" argument, and call it only when the user agrees.`,
      'Never turn a note that is merely related into evidence.',
      ...EVIDENCE,
    ],
  },
];

/** Stable selection IDs. The instructions ship with the plugin and never come from client text. */
export const BUNDLED_SKILLS: readonly BundledSkill[] = [MEETING_SKILL, ...RESEARCH_SKILLS];

export function bundledSkill(uuid: string): BundledSkill | undefined {
  return BUNDLED_SKILLS.find((skill) => skill.uuid === uuid.toLowerCase());
}

export function bundledSkillText({ name, instructions }: BundledSkill): string {
  return [`# ${name}`, ...instructions.map((line) => `- ${line}`)].join('\n');
}

function hasSkill(skills: readonly SkillSummary[], { name }: SkillSummary): boolean {
  return skills.some((skill) => skill.name.toLowerCase() === name.toLowerCase());
}

/** The bundled skills that the page doesn't have, by name. */
export function missingBundledSkills(skills: readonly SkillSummary[]): BundledSkill[] {
  return BUNDLED_SKILLS.filter((skill) => !hasSkill(skills, skill));
}

/** For the menu. Once the bundled skills are on the user's page, only the page counts: one deleted there is gone. */
export function withBundledSkills(skills: readonly SkillSummary[]): SkillSummary[] {
  const isOnPage = RESEARCH_SKILLS.some((skill) => hasSkill(skills, skill));
  return isOnPage ? [...skills] : [...skills, ...missingBundledSkills(skills)];
}
