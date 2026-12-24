import type { SkillSummary } from '../contracts/skills.ts';

const evidence = `Place a citation immediately after each factual claim. For a block you actually read, use ((uuid)) with its real UUID. For automatically attached numbered notes only, cite [1] as [N1], [2] as [N2], and so on. Never use these numbers for separate tool results. Use [[Page]] for a page-level observation. For an authorized web source you opened, use [title](https://...) with its actual URL. Keep note contents private. Distinguish observations, inferences and unknowns. Never invent citations or treat an analogy as evidence.`;

type ResearchSkill = SkillSummary & { instructions: string };

/** Stable selection IDs. The instructions ship with the plugin and never come from client text. */
export const RESEARCH_SKILLS: readonly ResearchSkill[] = [
  {
    uuid: 'bef76223-cc64-4991-98ee-419994848e35',
    name: 'Analogical search',
    description: 'Find a solution from another field that shares the same constraints.',
    instructions: `Describe the goal, constraint, failure and feedback loop in domain-neutral terms. Search for the original problem and two different processes with that structure using different vocabulary. Prefer relevant examples from distinct areas. Map each source to the target step by step. Explain where the analogy breaks and propose one cheap test of the transfer. ${evidence}`,
  },
  {
    uuid: '8883566d-28bb-490d-ad2f-1c241c1469a7',
    name: 'Investigate this page',
    description: 'Trace the current page through references, disagreements and changes over time.',
    instructions: `Use the attached or explicitly named page. If its identity is unclear, ask which page to investigate. Read missing sections, relevant backlinks and linked sources within the requested scope. Compare earlier and later accounts. Separate journal dates, actual event dates and edits. Summarize the main question, decisions, contrary evidence and the next unresolved question. ${evidence}`,
  },
  {
    uuid: 'fc096c97-a225-410b-9235-9785f4fc898b',
    name: 'Evidence-backed investigation',
    description: 'Check each claim against sources and show clickable references.',
    instructions: `Break the question into testable claims. Search for support and counterexamples under alternative interpretations. Inspect the original passages and their dates, reusing material already provided. Request include_ids where available. For each claim show the evidence for and against it, confidence, and what could change the conclusion. Identify gaps in coverage. ${evidence}`,
  },
  {
    uuid: '8245a3a7-b5ff-4a35-ba27-048758e70829',
    name: 'Competing mechanisms',
    description: 'Compare rival explanations and find observations that distinguish them.',
    instructions: `Define the observed effect. Develop at least two plausible causal chains plus a measurement or selection explanation. For each, derive a distinct prediction and look for disconfirming observations, including earlier periods. Compare predictions with the notes. Identify the observation that would best distinguish the remaining explanations. ${evidence}`,
  },
  {
    uuid: 'ada76e7c-6ac0-497e-9718-afe7332583d3',
    name: 'Experiment design',
    description: 'Turn an idea into a small test with an explicit decision rule.',
    instructions: `Describe the hypothesis and strongest alternative. Use prior attempts to choose a baseline, comparison, variable to change, metric, time window and relevant confounders. State predicted outcomes under each explanation. Propose a low-cost reversible pilot, stopping conditions and a decision rule including inconclusive results. Mark assumptions and missing data. Do not run the experiment. ${evidence}`,
  },
  {
    uuid: '33d78706-74f9-41d3-9f4b-43620f388520',
    name: 'Argument map',
    description: 'Show which notes support a claim and which speak against it.',
    instructions: `Take the claim or question from the message or the attached page; ask if there is none. If argument_map is available, call it first to see the links that exist already. Then search for notes that support the claim and, just as hard, for notes that speak against it. Read each passage before you judge it. Give the claim, the evidence for it, the evidence against it and the open questions, and say which evidence is weak. Show the map as a mermaid flowchart, with "supports" and "opposes" on the arrows and a few words of each note in the boxes. If link_notes is available, offer to save the links between the user's own notes with its "relation" argument, and call it only when the user agrees. Never turn a note that is merely related into evidence. ${evidence}`,
  },
];

export function researchSkill(uuid: string): ResearchSkill | undefined {
  return RESEARCH_SKILLS.find((skill) => skill.uuid === uuid.toLowerCase());
}
