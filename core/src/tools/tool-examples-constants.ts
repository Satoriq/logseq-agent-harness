/**
 * Sample calls that go into tool descriptions. A schema says which arguments
 * exist; a sample shows which of them go together. Every id is a visible
 * placeholder, so a model cannot mistake one for a real block.
 */

export type Example = Readonly<Record<string, unknown>>;

const BLOCK_ID = '<id from a read>';
const OTHER_BLOCK_ID = '<another id>';

export const TOOL_EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  search_blocks: [
    { query: 'boiler repair quote' },
    { query: 'dentist', date_field: 'journal', from: '2026-11-01', to: '2026-11-30' },
  ],
  search_pages: [{ query: 'budget' }],
  get_page: [{ title: 'Kitchen renovation', depth: 3 }],
  get_pages: [{ titles: ['Kitchen renovation', 'Garden'], backlinks: true }],
  find_by_property: [
    { name: 'priority', value: 'High' },
    { name: 'deadline', from: '2026-12-01', to: '2026-12-31' },
  ],
  list_nodes: [{ tags: ['Book'], properties: ['rating'] }],
  list_tasks: [{ status: 'doing' }],
  insert_blocks: [
    { page: 'Kitchen renovation', markdown: '- Quotes\n  - Tiles: 400\n  - Paint: 90' },
    { parent_uuid: BLOCK_ID, position: 'after', markdown: '- Call the plumber back' },
  ],
  update_blocks: [
    { edits: [{ uuid: BLOCK_ID, content: 'Tiles cost 420, not 400' }] },
    { edits: [{ uuid: BLOCK_ID, add_tags: ['Book'], set_properties: { rating: 4, author: '[[Lesya Ukrainka]]' } }] },
  ],
  update_page: [{ page: 'Kitchen renovation', add_tags: ['Project'], set_properties: { deadline: '2026-12-20' } }],
  create_task: [{ content: 'Order the tiles', page: 'Kitchen renovation', status: 'todo' }],
  start_plan: [{ title: 'Prepare the trip to Lviv', steps: ['Compare trains', 'Book a room'], page: 'Trips' }],
  update_plan: [{ steps: [{ uuid: BLOCK_ID, status: 'done', note: 'The 7:10 train is the cheapest' }] }],
  move_blocks: [{ moves: [{ uuid: BLOCK_ID, parent_uuid: OTHER_BLOCK_ID, position: 'last-child' }] }],
  link_notes: [
    {
      links: [
        { note: BLOCK_ID, page: 'Garden' },
        { note: OTHER_BLOCK_ID, parent_uuid: '<id of the heading>' },
      ],
    },
    { links: [{ note: BLOCK_ID, parent_uuid: '<id of the claim>', relation: 'supports' }] },
  ],
  argument_map: [{ page: 'Should we move?' }],
  journal_summaries: [{ from: '2026-03-01', to: '2026-05-31', detail: 'months' }],
  create_property: [{ name: 'rating', type: 'number', cardinality: 'one' }],
  record_in_project: [
    { kind: 'decision', text: 'We use oak for the floor', why: 'It can be sanded again', source: BLOCK_ID },
    { kind: 'state', text: 'The kitchen has no water', until: '2026-12-20' },
  ],
  remember: [{ text: 'Prefers short answers in Ukrainian', topic: 'How I like answers' }],
};
