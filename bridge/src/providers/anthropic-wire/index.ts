import { anthropicBlock } from '../anthropic-block.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { iterateServerSentEvents, openApiEventStream, refusedKeyError } from '../api-stream-utils.ts';
import type {
  ApiConversationSession,
  ApiProtocolAdapter,
  ApiRequestOptions,
  ApiResponseStep,
  ApiStreamHandlers,
  ApiToolResult,
} from '../api-protocol-types.ts';
import { readRecord } from '../../../../core/src/shared/field-readers.ts';
import { API_VERSION, FALLBACK_BETA, HAS_FALLBACK } from './anthropic-wire-constants.ts';
import { AnthropicMessageStream } from './message-stream.ts';

/**
 * Anthropic's Messages API. Blocks from a step go back unchanged in the next request of the same
 * turn: thinking blocks carry a signature, and tool calls need the thinking that led to them.
 */

/** What the model itself allows, from Anthropic's model endpoint. */
type ModelLimits = { maxTokens: number; thinksAdaptively: boolean };

/** Off isn't "off" on every model. Models with no way to turn thinking off don't offer it. */
function thinkingConfigurationFor(requestOptions: ApiRequestOptions): Record<string, unknown> {
  if (requestOptions.effort !== 'off') return { type: 'adaptive', display: 'summarized' };

  return requestOptions.model.includes('sonnet') ? { type: 'between_tools' } : { type: 'disabled' };
}

export const anthropicMessagesAdapter: ApiProtocolAdapter = (requestOptions) => new AnthropicSession(requestOptions);

// Messages requires max_tokens. Use the model's own maximum for every step in this turn.
async function readModelLimits({ url, label, model, key, signal }: ApiRequestOptions): Promise<ModelLimits> {
  const endpoint = new URL(`models/${encodeURIComponent(model)}`, url);
  const response = await fetch(endpoint, {
    headers: { 'x-api-key': key, 'anthropic-version': API_VERSION },
    signal,
    redirect: 'error',
  });
  if (response.status === HTTP_STATUS.unauthorized) throw refusedKeyError(label);
  if (!response.ok) throw new Error(`Anthropic model lookup failed (HTTP ${response.status}) for ${model}.`);

  const info = readRecord(await response.json());
  const maxTokens = info.max_tokens;

  if (typeof maxTokens !== 'number' || !Number.isSafeInteger(maxTokens) || maxTokens <= 0) {
    throw new Error(`Anthropic returned no valid output maximum for ${model}.`);
  }

  const thinkingTypes = readRecord(readRecord(readRecord(info.capabilities).thinking).types);
  return { maxTokens, thinksAdaptively: readRecord(thinkingTypes.adaptive).supported !== false };
}

class AnthropicSession implements ApiConversationSession {
  #limits?: ModelLimits;
  readonly #options: ApiRequestOptions;
  readonly #messages: unknown[];

  constructor(options: ApiRequestOptions) {
    this.#options = options;
    this.#messages = options.messages.map(requestMessage);
  }

  async step(handlers: ApiStreamHandlers): Promise<ApiResponseStep> {
    const { key, label, model, effort } = this.#options;
    const allowsFallback = HAS_FALLBACK.test(model) && effort !== 'off';
    this.#limits ??= await readModelLimits(this.#options);
    const response = await openApiEventStream(
      this.#options,
      {
        'x-api-key': key,
        'anthropic-version': API_VERSION,
        ...(allowsFallback ? { 'anthropic-beta': FALLBACK_BETA } : {}),
      },
      { ...this.#requestBody(this.#limits), ...(allowsFallback ? { fallbacks: 'default' } : {}) },
    );
    const stream = new AnthropicMessageStream(label, handlers);
    for await (const event of iterateServerSentEvents(response)) stream.receive(event);

    const { content, step } = stream.finish();
    this.#messages.push({ role: 'assistant', content });
    return step;
  }

  #requestBody({ maxTokens, thinksAdaptively }: ModelLimits): Record<string, unknown> {
    const { model, effort, system, tools } = this.#options;
    return {
      model,
      max_tokens: maxTokens,
      stream: true,
      system,
      messages: this.#messages,
      ...(tools.length > 0 ? { tools: tools.map(toolDefinition) } : {}),
      // Caches the prompt, tools and earlier steps, so each round of a tool loop costs far less.
      cache_control: { type: 'ephemeral' },
      // Older models, such as Haiku 4.5, refuse a request that names this kind of thinking.
      ...(thinksAdaptively ? { thinking: thinkingConfigurationFor(this.#options) } : {}),
      ...(effort === 'auto' || effort === 'off' ? {} : { output_config: { effort } }),
    };
  }

  /** All results of a step go back in one message. */
  addResults(toolResults: ApiToolResult[]): void {
    this.#messages.push({
      role: 'user',
      content: toolResults.map((toolResult) => ({
        type: 'tool_result',
        tool_use_id: toolResult.id,
        content: toolResult.text,
        ...(toolResult.isError ? { is_error: true } : {}),
      })),
    });
  }
}

function requestMessage({ role, text, images = [], pdfs = [] }: ApiRequestOptions['messages'][number]): unknown {
  if (!images.length && !pdfs.length) return { role, content: text };

  const media = [...images, ...pdfs].map(anthropicBlock);
  return { role, content: [{ type: 'text', text }, ...media] };
}

function toolDefinition({ name, description, inputSchema }: ApiRequestOptions['tools'][number]): unknown {
  return { name, description, input_schema: inputSchema };
}
