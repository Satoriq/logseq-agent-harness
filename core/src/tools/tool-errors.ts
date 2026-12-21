/** Stable, user-facing tool-boundary messages shared by both runtime writers. */
export const TOOL_ERROR = {
  writesNeedPanel: 'Writes need the Logseq AI panel, where you approve them.',
  graphChanged:
    'The open graph or its privacy rules changed while this was being read. Nothing was sent. Read it again.',
  blockUuid: '"uuid" must be a block uuid',
  argumentsNotObject: 'the arguments must be a JSON object.',
  unknownTool: (name: string) => `there is no tool called "${name}". Use one of the tools you were given.`,
  stoppedAtBannedWords:
    'The user stopped this request at a banned-words review. Nothing from this result was sent. Stop here and do not retry.',
  krakenAlreadyRead:
    'You already read this in this run, so it was not read again. Links often lead in a circle. Go on with pages you have not read, or write the report if none are left.',
  krakenReadEnough:
    'You have read as much as fits in your context window. Do not read more. Write the report now and list the pages you did not get to.',
} as const;
