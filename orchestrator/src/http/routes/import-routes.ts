import { MEETING_PROMPT_LIMIT } from '../../../../core/src/contracts/project-import.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { isEffort } from '../../providers/provider-utils.ts';
import type { PickedImport } from '../../../../core/src/contracts/project-import.ts';
import { MAX_ATTACHMENT_NAME_CHARS } from '../../../../core/src/contracts/attachment-limits.ts';
import type { ProjectImporter } from '../../projects/project-importer.ts';
import { explained, readChoice } from './explained.ts';
import { badRequest, notFound } from '../http-error.ts';
import { isUuid, readJsonBody } from '../request-body.ts';
import { requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

const NO_PROJECT = 'This project is not in the graph that the Orchestrator has open.';

/** Files that the user brings into a project. Only the panel's own token reaches this, never a model or an app. */
export const IMPORT_ROUTES: Routes = {
  'POST project-import/:id/generate': (context) =>
    explained(async () => {
      const project = requireUuid(context, NO_PROJECT);
      const { uuid, prompt, choice, saveChat } = await readJsonBody(context.request);

      if (
        typeof uuid !== 'string' ||
        !isUuid(uuid) ||
        typeof prompt !== 'string' ||
        !prompt.trim() ||
        prompt.length > MEETING_PROMPT_LIMIT
      ) {
        throw badRequest('A meeting and prompt are required.');
      }

      if (!isRecord(choice) || !isEffort(choice.effort)) throw badRequest('Invalid effort.');

      const { turns, store } = context.dependencies;
      context.reply(
        await requireImporter(context).generate(
          project,
          {
            uuid: uuid.toLowerCase(),
            prompt,
            choice: { ...readChoice(choice), effort: choice.effort },
            saveChat: saveChat === true,
          },
          { providers: turns.providers(), store, guidance: await context.dependencies.settings?.modePrompt('meeting') },
        ),
      );
    }),
  'POST project-private/:id': (context) => explained(() => markPrivate(context)),
  'POST project-import/:id': async (context) => {
    const uuid = requireUuid(context, NO_PROJECT);
    const importer = requireImporter(context);
    const body = await readJsonBody(context.request);
    const file = readFile(body);
    context.reply(await (body.apply === true ? importer.import(uuid, file) : importer.preview(uuid, file)));
  },
};

async function markPrivate(context: RouteContext): Promise<void> {
  await requireImporter(context).markPrivate(requireUuid(context, NO_PROJECT));
  context.reply({ ok: true });
}

function requireImporter({ dependencies }: RouteContext): ProjectImporter {
  if (!dependencies.importer) throw notFound();

  return dependencies.importer;
}

function readFile({ name, kind, text, data }: Record<string, unknown>): PickedImport {
  if (typeof name !== 'string' || name === '' || name.length > MAX_ATTACHMENT_NAME_CHARS) {
    throw badRequest('"name" must be a file name');
  }

  if (kind !== 'meeting' && kind !== 'document') throw badRequest('"kind" must be meeting or document');
  if (typeof text === 'string') return { name, kind, text };
  if (typeof data === 'string') return { name, kind, data };

  throw badRequest('"text" or "data" is needed');
}
