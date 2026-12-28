/** Every write tool names notes, places, tags and projects with the same arguments and the same words. */

export const textArg = (description: string) => ({ type: 'string', description }) as const;
export const namesArg = (description: string) => ({ type: 'array', items: { type: 'string' }, description }) as const;

export const WRITE_ARG = {
  uuid: textArg('Block id from [id:...] in a result'),
  page: textArg('Existing page: its title, or a journal day as YYYY-MM-DD'),
  parentUuid: textArg('Instead of "page": the id of the block to put it under'),
  position: {
    type: 'string',
    enum: ['last-child', 'first-child', 'after'],
    description: 'At the end of that place (default), at its top, or right after the block in "parent_uuid"',
  },
  project: textArg('Name of the project, if this chat or connection has none'),
  addTags: namesArg('Existing tags to add, without #'),
  removeTags: namesArg('Tags to remove, without #'),
  removeProperties: namesArg('Names of properties to remove'),
} as const;
