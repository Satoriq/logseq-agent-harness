import type { ContinueStatus } from '../../../../core/src/contracts/chat-records.ts';

export type SampleChat = ContinueStatus & { prompt: string };

/** Shown in the graph "Demo" only, so the list can be tried without a Continue run. */
export const DEMO_CHATS: readonly SampleChat[] = [
  {
    prompt: 'Check all ten projects for overdue tasks.',
    id: 'demo-weekly',
    title: 'Weekly project review',
    state: 'running',
    summary: 'Reviewed six of ten projects. Checking the remaining four for overdue tasks.',
  },
  {
    prompt: 'Group my meeting notes by project. Ask before moving them.',
    id: 'demo-approve',
    title: 'Organize meeting notes',
    state: 'warning',
    summary: 'Found 12 notes to move. Approve the proposed changes in chat.',
  },
  {
    prompt: 'Compare the methods in these three papers.',
    id: 'demo-limits',
    title: 'Compare research papers',
    state: 'running',
    limited: true,
    summary: 'Both providers reached their limits. Claude resets first at 16:30.',
  },
  {
    prompt: 'Fix duplicate page references in my reading notes.',
    id: 'demo-stalled',
    title: 'Resolve duplicate references',
    state: 'warning',
    summary: 'Two attempts found the same unresolved links. Still checking alternative page names.',
  },
  {
    prompt: 'Build a launch checklist for Atlas.',
    id: 'demo-input',
    title: 'Prepare launch checklist',
    state: 'warning',
    summary: 'Two projects have the same name. Choose the correct project to continue.',
  },
  {
    prompt: 'Summarize the attached interview transcripts.',
    id: 'demo-error',
    title: 'Summarize interview transcripts',
    state: 'error',
    summary: 'The attachment could not be read. Attach a readable copy to resume.',
  },
  {
    prompt: 'Turn the discussion list into an agenda by owner.',
    id: 'demo-agenda',
    title: 'Team meeting agenda',
    state: 'finished',
    summary: 'Grouped eight discussion items by owner. Verified every item appears in the agenda.',
  },
  {
    prompt: 'Archive completed tasks and leave open tasks alone.',
    id: 'demo-archive',
    title: 'Archive completed tasks',
    state: 'finished',
    summary: 'Archived 24 completed tasks. Verified all open tasks remained in place.',
  },
  {
    prompt: 'Combine the weekly reports and verify the totals.',
    id: 'demo-summary',
    title: 'Monthly summary',
    state: 'finished',
    summary: 'Summarized four weekly reports. Checked the totals against the original notes.',
  },
];
