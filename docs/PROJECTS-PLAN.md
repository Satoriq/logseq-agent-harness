# Projects in Logseq AI

[Using projects](GUIDE.md#projects-and-connected-apps) · [Manual checks](TESTING.md#projects-skills-and-memory)
· [Decisions](PLAN.md)

## Pages and instructions

A project is a regular Logseq page listed on **AI Projects**. The plugin can create a page from
the [project template](../core/src/projects/project-template.ts) or adopt an existing page.
Adoption keeps the existing text. Removing a project drops its listing and revokes project
connections while retaining the page.

- [Project context](../core/src/projects/open-project.ts) includes permitted goals, state,
  decisions, open questions and instructions. The [Orchestrator prompt](../orchestrator/src/prompts/project-rules.ts)
  includes project-specific rules only in a project chat.
- **Edit instructions…** in the project menu opens the editor for the whole project. The text is a
  hidden property of the project’s page. The older heading **Instructions for the AI** is ordinary
  text. The **Agent instruction** property on a field heading takes priority for that field. [Default instructions](../plugin/src/app/agent-instructions.ts)
  are supplied on new template fields. Users can add the property to custom fields.
- [Field rules](../core/src/projects/agent-instruction.ts) come from actual properties. Imported text
  and pasted lines that look like a property stay ordinary content. Logseq can store a property
  value in a separate block. Keep those blocks out of ordinary note text and the search index.
  Changes to instructions require review even when ordinary edits can apply automatically.
- Preserve previous states, sources, dates and assumptions when recording a decision. A record
  marked `Confirmed: no` is a proposal. **Look for newer notes…** helps check whether its assumptions
  still hold.

## Search and access

[Membership](../core/src/projects/project-members.ts) includes the project page and its descendants,
pages explicitly linked under **Pages**, meeting and document pages linked on their own lines under
the matching headings, and individual blocks elsewhere that link to the project, including their
children. Subprojects are traversed with cycle and depth checks. A date or incidental link in a
decision does not add the entire linked page.

A project chat searches all notes. **Context → Note search scope** can keep the tab’s searches to one project,
which then also finds the saved chats of that project and its sub-projects. App connections use a separate access
check. [Project settings](../core/src/contracts/project-access.ts) default to project-limited access
and allow saved project chats, which a connected app then also finds in its searches. Check both settings when testing a client. General graph privacy and
the **Connected apps** write permissions still apply. Protect separately linked pages where needed.

[Connections](../orchestrator/src/projects/project-connections.ts) have separate credentials for Claude Code
and Codex. Claude Code uses a project command in the repository folder. Codex can see its project
server across folders. A second whole-graph server can still provide broader access.

## Imports and investigations

- [Project imports](../orchestrator/src/projects/project-importer.ts) accept meeting transcripts and documents.
  For Notion, unzip the Markdown export and select the Markdown files. Imported links, tags and
  mentions become plain text. The import ledger distinguishes new, changed and unchanged files.
- The [meeting form](../plugin/src/chat/project-import-dialog/meeting-form.ts) lets the user select a
  model and edit the prompt. [Generated notes](../orchestrator/src/projects/meeting-notes.ts) appear above
  the original transcript. Saving a project chat is optional. Check the [meeting date](../orchestrator/src/projects/meeting-date.ts)
  separately from the import date.
- [Investigations](../orchestrator/src/investigations/investigations.ts) process a question in batches.
  The user can count notes, narrow by keyword and choose the project or graph where permitted.
  The [runner](../orchestrator/src/investigations/investigation-runner.ts) coordinates model calls.
  Open steps containing note text stay in memory. Saved progress supports resuming later.
  Check the quoted evidence against the live blocks and the reader’s current access.

See the [source map](../orchestrator/src/README.md) and [focused test list](TESTING.md#focused-tests)
for the related modules and regression suites.
