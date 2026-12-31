import { iterateServerSentEvents, openApiEventStream, parseToolArguments, streamError } from './api-stream-utils.ts';
import type {
  ApiConversationSession,
  ApiProtocolAdapter,
  ApiRequestOptions,
  ApiResponseStep,
  ApiStreamHandlers,
  ApiToolCall,
  ApiToolResult,
} from './api-protocol-types.ts';
import { readFiniteNumber, readList, readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../core/src/shared/field-readers.ts';
import { isRecord } from '../../../core/src/shared/guards.ts';

const COMPLETED = 'response.completed';

const INCOMPLETE = 'response.incomplete';
const CONTENT_FILTER = 'content_filter';
/** The model's answer, or its own words when it declines. Both belong in the reply. */
const REPLY_TEXT_EVENTS: ReadonlySet<unknown> = new Set(['response.output_text.delta', 'response.refusal.delta']);

type FinishedResponse = { response: Data; stop: ApiResponseStep['stop'] };

/**
 * The Responses API (OpenAI, xAI). OpenAI's current models need it for tool calling.
 * store: false keeps notes off the provider's servers, so the orchestrator carries the conversation:
 * each step's output items, reasoning included, go back unchanged in the next request.
 */

/** The error can be inside the response, beside it, or the event itself. */
function failureMessage(streamEvent: Data): string {
  const responseError = readRecord(readRecord(streamEvent.response).error);
  return (
    readText(responseError.message) ??
    readText(readRecord(streamEvent.error).message) ??
    readText(streamEvent.message) ??
    'the reply failed'
  );
}

export const responsesApiAdapter: ApiProtocolAdapter = (requestOptions) => new ResponsesSession(requestOptions);

class ResponsesSession implements ApiConversationSession {
  readonly #options: ApiRequestOptions;
  readonly #input: unknown[];

  constructor(options: ApiRequestOptions) {
    this.#options = options;
    this.#input = options.messages.map(inputMessage);
  }

  async step(handlers: ApiStreamHandlers): Promise<ApiResponseStep> {
    const httpResponse = await openApiEventStream(
      this.#options,
      { authorization: `Bearer ${this.#options.key}` },
      this.#requestBody(),
    );
    const { response, stop } = await this.#readResponse(httpResponse, handlers);
    const outputItems = readList(response.output).map(readRecord);
    this.#input.push(...outputItems);
    const usage = usageOf(response);
    return {
      toolCalls: stop === 'end' ? toolCallsIn(outputItems) : [],
      stop,
      ...(stop === 'refusal' ? { notice: `${this.#options.label} blocked this reply with its content filter.` } : {}),
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      usage,
    };
  }

  #requestBody(): Record<string, unknown> {
    const { model, system, tools, sendEffort, effort } = this.#options;
    return {
      model,
      instructions: system,
      input: this.#input,
      ...(tools.length > 0 ? { tools: tools.map(toolDefinition) } : {}),
      stream: true,
      store: false,
      ...(sendEffort && effort !== 'auto' ? { reasoning: { effort: effort === 'off' ? 'none' : effort } } : {}),
    };
  }

  async #readResponse(httpResponse: Response, handlers: ApiStreamHandlers): Promise<FinishedResponse> {
    const { label } = this.#options;
    let finished: FinishedResponse | null = null;

    for await (const event of iterateServerSentEvents(httpResponse)) {
      if (event.type === 'response.failed' || event.type === 'error') throw streamError(label, failureMessage(event));
      if (event.type === COMPLETED || event.type === INCOMPLETE) finished = finishedResponse(event);

      passOnDelta(event, handlers);
    }

    if (!finished) throw new Error(`${label}: the reply ended early.`);

    return finished;
  }

  addResults(toolResults: ApiToolResult[]): void {
    for (const { id, text, isError } of toolResults) {
      this.#input.push({ type: 'function_call_output', call_id: id, output: isError ? `Error: ${text}` : text });
    }
  }
}

function passOnDelta({ type, delta }: Data, handlers: ApiStreamHandlers): void {
  if (REPLY_TEXT_EVENTS.has(type)) handlers.text(readText(delta) ?? '');
  if (type === 'response.reasoning_summary_text.delta') handlers.thinking(readText(delta) ?? '');
}

function finishedResponse({ type, response }: Data): FinishedResponse | null {
  if (!isRecord(response)) return null;
  if (type !== INCOMPLETE) return { response, stop: 'end' };

  const { reason } = readRecord(response.incomplete_details);
  return { response, stop: reason === CONTENT_FILTER ? 'refusal' : 'length' };
}

function inputMessage({ role, text, images = [], pdfs = [] }: ApiRequestOptions['messages'][number]): unknown {
  if (!images.length && !pdfs.length) return { role, content: text };

  const imageParts = images.map((image) => ({
    type: 'input_image',
    image_url: `data:${image.mediaType};base64,${image.data}`,
  }));
  const documents = pdfs.map(({ name, data }) => ({
    type: 'input_file',
    filename: name,
    file_data: `data:application/pdf;base64,${data}`,
  }));
  return { role, content: [{ type: 'input_text', text }, ...imageParts, ...documents] };
}

/** Left out, `strict` lets OpenAI rewrite the schema, and optional fields become required. */
function toolDefinition({ name, description, inputSchema }: ApiRequestOptions['tools'][number]): unknown {
  return { type: 'function', name, description, parameters: inputSchema, strict: false };
}

function toolCallsIn(outputItems: readonly Data[]): ApiToolCall[] {
  return outputItems
    .filter((outputItem) => outputItem.type === 'function_call')
    .map((outputItem) => ({
      id: readText(outputItem.call_id) ?? '',
      name: readText(outputItem.name) ?? '',
      arguments: parseToolArguments(readText(outputItem.arguments) ?? ''),
    }));
}

function usageOf(response: Data) {
  const usage = readRecord(response.usage);
  const cacheReadTokens = readFiniteNumber(readRecord(usage.input_tokens_details).cached_tokens);
  const reasoningTokens = readFiniteNumber(readRecord(usage.output_tokens_details).reasoning_tokens);
  return {
    inputTokens: readFiniteNumber(usage.input_tokens) ?? 0,
    outputTokens: readFiniteNumber(usage.output_tokens) ?? 0,
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
  };
}
