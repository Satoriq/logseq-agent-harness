import { errorMessage } from '../../../core/src/shared/errors.ts';
import { FORGET_TEXT } from '../chat/forget-dialog/forget-dialog-constants.ts';
import { openForgetDialog } from '../chat/forget-dialog/index.ts';
import { currentOrchestratorClient } from './logseq-host.ts';
import type { PanelHost } from './panel-host.ts';

/** "Forget this" of a block's menu. The Orchestrator keeps the chats and suggestions, so it needs one. */
export async function forgetBlock(panel: Pick<PanelHost, 'dialogRoot'>, uuid: string): Promise<void> {
  const orchestrator = currentOrchestratorClient();

  if (!orchestrator) {
    await logseq.UI.showMsg(FORGET_TEXT.noOrchestrator, 'warning');
    return;
  }

  try {
    const host = await panel.dialogRoot();
    openForgetDialog({
      ...{ doc: host.ownerDocument, host, uuid },
      port: {
        preview: (id) => orchestrator.projects.forgetPreview(id),
        forget: (id, copies) => orchestrator.projects.forget(id, copies),
      },
    });
  } catch (error) {
    await logseq.UI.showMsg(errorMessage(error, FORGET_TEXT.failed), 'warning');
  }
}
