import type { McpServersReply, McpServerStatus, McpSignIn } from '../../../../core/src/contracts/mcp-servers.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import type { StatusMessage } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { wait } from '../../shared/wait.ts';
import { MCP_DIALOG_CLASS, MCP_DIALOG_KEY, MCP_DIALOG_TEXT, SIGN_IN_POLL_MS } from './mcp-picker-constants.ts';
import { McpServerForm } from './mcp-server-form.ts';
import type { McpServersPort } from './types.ts';

export type McpServerDialogOptions = {
  doc: Document;
  host: HTMLElement;
  port: McpServersPort;
  /** Signs in again at this one instead of adding a server. */
  server?: Pick<McpServerStatus, 'id' | 'name'>;
  onConnected: () => void;
};

/** Adds an MCP server, or signs in again at one. A sign-in happens in the browser, and this waits for it. */
class McpServerDialog {
  readonly #options: McpServerDialogOptions;
  readonly #modal: ModalDialog;
  readonly #form: McpServerForm;
  #signIn: McpSignIn | null = null;
  #isWorking = false;

  constructor(options: McpServerDialogOptions) {
    const { doc, host, server } = options;
    const title = server ? MCP_DIALOG_TEXT.signInTitle(server.name) : MCP_DIALOG_TEXT.title;
    this.#options = options;
    this.#modal = new ModalDialog({
      ...{ document: doc, host, label: title, title, closeTitle: MCP_DIALOG_TEXT.close },
      ...{ instanceKey: MCP_DIALOG_KEY, onClose: () => this.#cancelSignIn() },
    });
    this.#form = new McpServerForm(doc, {
      signal: this.#modal.lifecycleSignal,
      onEnter: () => void this.#connect(),
    });
  }

  open(): void {
    this.#modal.open();

    if (this.#options.server) {
      void this.#connect();
      return;
    }

    this.#showForm();
    this.#form.focus();
  }

  #button(label: string, title: string, onClick: () => void): HTMLButtonElement {
    return createButton(this.#options.doc, {
      ...{ className: MCP_DIALOG_CLASS.primaryButton, label, title, onClick },
      ...{ signal: this.#modal.lifecycleSignal, disabled: this.#isWorking },
    });
  }

  #showForm(message?: StatusMessage): void {
    if (this.#modal.isClosed) return;

    const { doc, server } = this.#options;
    const status = message && createStatusLine(doc, message.text, message.tone);
    setChildren(
      this.#modal.body,
      server ? [status] : [createStatusLine(doc, MCP_DIALOG_TEXT.about), this.#form.root, status],
    );
    setChildren(this.#modal.actions, [
      this.#button(MCP_DIALOG_TEXT.connect, MCP_DIALOG_TEXT.connectTitle, () => void this.#connect()),
    ]);
  }

  async #connect(): Promise<void> {
    if (this.#isWorking) return;

    const { port, server } = this.#options;
    const added = this.#form.server;

    if (!server && !added) {
      this.#showForm({ text: MCP_DIALOG_TEXT.incomplete, tone: 'bad' });
      return;
    }

    this.#isWorking = true;
    this.#showForm({ text: MCP_DIALOG_TEXT.connecting, tone: 'neutral' });

    try {
      const reply = server ? await port.change(server.id, 'sign-in') : await port.add(added ?? { name: '', url: '' });
      this.#isWorking = false;
      this.#follow(reply);
    } catch (error) {
      this.#fail(errorMessage(error, MCP_DIALOG_TEXT.failed));
    }
  }

  #follow({ signIn }: McpServersReply): void {
    if (!signIn) {
      this.#finish();
      return;
    }

    this.#signIn = signIn;
    if (this.#modal.isClosed) this.#cancelSignIn();
    else this.#showSignIn(signIn, false);
  }

  /** The address comes from the server, so the user sees where they go before anything opens. */
  #showSignIn(signIn: McpSignIn, isOpened: boolean): void {
    const { doc, port } = this.#options;
    const { host } = new URL(signIn.url);
    setChildren(this.#modal.body, [
      createStatusLine(doc, MCP_DIALOG_TEXT.signIn(host)),
      isOpened && createStatusLine(doc, MCP_DIALOG_TEXT.waiting),
    ]);
    const label = isOpened ? MCP_DIALOG_TEXT.openAgain : MCP_DIALOG_TEXT.openPage(host);
    const button = this.#button(label, '', () => {
      port.openLink(signIn.url);
      if (isOpened) return;

      this.#showSignIn(signIn, true);
      void this.#waitForBrowser(signIn);
    });
    setChildren(this.#modal.actions, [button]);
    button.focus();
  }

  async #waitForBrowser({ id }: McpSignIn): Promise<void> {
    try {
      while (!this.#modal.isClosed) {
        await wait(SIGN_IN_POLL_MS);
        const { state, error = MCP_DIALOG_TEXT.failed } = await this.#options.port.signInProgress(id);
        if (state === 'waiting') continue;

        this.#signIn = null;
        if (state === 'done') this.#finish();
        else this.#fail(error);

        return;
      }
    } catch (error) {
      this.#fail(errorMessage(error, MCP_DIALOG_TEXT.failed));
    }
  }

  #fail(text: string): void {
    this.#isWorking = false;
    this.#cancelSignIn();
    this.#showForm({ text, tone: 'bad' });
  }

  #finish(): void {
    if (this.#modal.isClosed) return;

    this.#modal.close();
    this.#options.onConnected();
  }

  /** Closing the window ends the sign-in too: a page that is still open then leads nowhere. */
  #cancelSignIn(): void {
    if (!this.#signIn) return;

    const { id } = this.#signIn;
    this.#signIn = null;
    this.#options.port.cancelSignIn(id).catch(() => undefined);
  }
}

export function openMcpServerDialog(options: McpServerDialogOptions): void {
  new McpServerDialog(options).open();
}
