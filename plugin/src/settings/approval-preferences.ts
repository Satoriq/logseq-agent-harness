import type { AutoApprove } from '../contracts/plugin-contracts';
import type { AI_APPROVAL_RULES, CHAT_APPROVAL_RULES } from './approval-preferences-constants.ts';

export type AiApprovalSettings = Partial<Record<(typeof AI_APPROVAL_RULES)[number]['setting'], boolean>>;

export function aiApprovalDefaults(settings: AiApprovalSettings): AutoApprove {
  return {
    writes: settings.aiAutoWrites === true,
    edits: settings.aiAutoEdits === true,
    deletes: settings.aiAutoDeletes === true,
  };
}

export type ChatApprovalSettings = Partial<Record<(typeof CHAT_APPROVAL_RULES)[number]['setting'], boolean>>;

export function chatApprovalDefaults(settings: ChatApprovalSettings): AutoApprove {
  return {
    writes: settings.chatAutoWrites === true,
    edits: settings.chatAutoEdits === true,
    deletes: settings.chatAutoDeletes === true,
  };
}
