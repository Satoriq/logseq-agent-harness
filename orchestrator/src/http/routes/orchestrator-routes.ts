import { realpath } from 'node:fs/promises';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import type { AgentController } from '../../automation/login-agent/index.ts';
import type { Provider } from '../../providers/provider-types.ts';
import { readJsonBody } from '../request-body.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { helperAppReply } from '../helper-app-route.ts';
import { answerHelperControl } from '../helper-control-route.ts';
import { microphoneLauncherReply } from '../microphone-launcher-route.ts';
import { recordSettingChange } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

/** This Orchestrator process and what it can run: providers, the login agent, the microphone launcher and the helper app. */
export const ORCHESTRATOR_ROUTES: Routes = {
  'GET codex-status': async ({ dependencies, reply }) => {
    const { codex } = dependencies;
    if (!codex) throw notFound();

    const status = await codex.status();
    const login = status.path && codex.login ? await codex.login(status.path) : 'unknown';
    const plan = login === 'chatgpt' ? await codex.plan?.() : undefined;
    reply({ ...status, login, ...(plan && { plan }) });
  },
  'GET claude-status': async ({ dependencies, reply }) => {
    if (!dependencies.claudeStatus) throw notFound();

    reply(await dependencies.claudeStatus());
  },
  'GET providers': listProviders,
  'GET agent': async (context) => {
    context.reply({ agent: await requireAgentControl(context).status() });
  },
  'POST agent': controlAgent,
  'GET microphone-launcher': answerMicrophoneLauncher,
  'POST microphone-launcher': answerMicrophoneLauncher,
  'GET helper': answerHelperApp,
  'POST helper': answerHelperApp,
  'GET helper/:id': answerHelperControl,
  'POST helper/:id': answerHelperControl,
};

async function listProviders({ dependencies, reply }: RouteContext): Promise<void> {
  const descriptions = await Promise.all([...dependencies.turns.providers()].map(describeProvider));
  reply({ providers: descriptions.filter((provider) => provider.models.length > 0) });
}

async function describeProvider(provider: Provider) {
  const models = await provider.models();
  return {
    id: provider.id,
    label: provider.label,
    ...(provider.executablePath
      ? {
          executablePath: provider.executablePath,
          resolvedExecutable: await realpath(provider.executablePath).catch(() => undefined),
        }
      : {}),
    locality: provider.locality,
    webSearch: provider.webSearch === true,
    imageInput: provider.imageInput === true,
    ...(provider.pdfInput ? { pdfInput: true } : {}),
    consult: provider.consult !== undefined,
    compact: provider.compact !== undefined,
    models,
    ...(provider.catalogError ? { catalogError: provider.catalogError } : {}),
  };
}

function requireAgentControl({ dependencies }: RouteContext): AgentController {
  if (!dependencies.agentControl) throw notFound('Login-agent control is unavailable in this orchestrator process.');

  return dependencies.agentControl;
}

const AGENT_ACTIONS = ['install', 'restart', 'stop', 'uninstall'] as const;
/** These change what starts at login, so the visible button has to say that the user agreed. */
const CONFIRMED_ACTIONS: ReadonlySet<unknown> = new Set<AgentAction>(['install', 'uninstall']);

type AgentAction = (typeof AGENT_ACTIONS)[number];

/** No model and no other client can reach this route: it needs the panel's own token. */
async function controlAgent(context: RouteContext): Promise<void> {
  const agentControl = requireAgentControl(context);
  const body = await readJsonBody(context.request);
  const action = AGENT_ACTIONS.find((name) => name === body.action);
  if (!action) throw badRequest(`"action" must be one of: ${AGENT_ACTIONS.join(', ')}`);

  if (CONFIRMED_ACTIONS.has(action) && body.confirm !== true) {
    throw badRequest(`"${action}" requires "confirm": true`);
  }

  const perform = agentControl[action];
  if (!perform) throw badRequest(`"${action}" is not available on this system`);

  try {
    const agent = await perform();
    recordSettingChange(context.dependencies, 'agent', action);
    context.reply({ agent }, HTTP_STATUS.accepted);
  } catch (error) {
    throw new HttpError(
      HTTP_STATUS.conflict,
      error instanceof Error ? error.message : 'could not control the login agent',
    );
  }
}

async function answerMicrophoneLauncher({ request, dependencies, reply }: RouteContext): Promise<void> {
  const answer = await microphoneLauncherReply({
    method: request.method ?? 'GET',
    request,
    launcher: dependencies.microphoneLauncher,
    audit: dependencies.audit,
  });
  reply(answer.body, answer.status);
}

async function answerHelperApp({ request, dependencies, reply }: RouteContext): Promise<void> {
  const answer = await helperAppReply({
    method: request.method ?? 'GET',
    request,
    helper: dependencies.helperApp,
    ...(dependencies.helperSupervisor ? { supervisor: dependencies.helperSupervisor } : {}),
    audit: dependencies.audit,
  });
  reply(answer.body, answer.status);
}
