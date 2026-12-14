import { z } from 'npm:zod';

export type LlmApiStyle = 'openai' | 'anthropic';

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface NeutralTool {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}

export interface LlmToolCall {
  name: string;
  input: unknown;
}

export interface LlmCompletion {
  text: string;
  toolCalls: LlmToolCall[];
}

export interface CompleteRequest {
  style: LlmApiStyle;
  baseUrl: string;
  apiKey?: string;
  model: string;
  system: string;
  messages: LlmMessage[];
  temperature: number;
  jsonMode?: boolean;
  disableThinking?: boolean;
  tools?: NeutralTool[];
  timeoutMs: number;
}

const openAiResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
          tool_calls: z
            .array(
              z.object({
                function: z.object({
                  name: z.string(),
                  arguments: z.string(),
                }),
              }),
            )
            .optional(),
        }),
      }),
    )
    .min(1),
});

const anthropicResponseSchema = z.object({
  content: z
    .array(
      z.object({
        type: z.string(),
        text: z.string().optional(),
        name: z.string().optional(),
        input: z.unknown().optional(),
      }),
    )
    .min(1),
});

const ollamaResponseSchema = z.object({
  message: z.object({
    content: z.string().optional(),
    tool_calls: z
      .array(
        z.object({
          function: z.object({
            name: z.string(),
            arguments: z.unknown(),
          }),
        }),
      )
      .optional(),
  }),
});

export async function complete(
  request: CompleteRequest,
  fetcher: typeof fetch = fetch,
): Promise<LlmCompletion> {
  const useOllamaNativeApi =
    request.style === 'openai' && isOllamaBaseUrl(request.baseUrl);
  let endpoint = useOllamaNativeApi
    ? ollamaEndpoint(request.baseUrl)
    : completionEndpoint(request.baseUrl, request.style);
  // Gemini's OpenAI-compatible endpoint requires the key as a query param
  // in addition to the Authorization header.
  if (
    request.baseUrl.includes('/v1beta/openai') &&
    request.apiKey &&
    !endpoint.includes('key=')
  ) {
    const separator = endpoint.includes('?') ? '&' : '?';
    endpoint = `${endpoint}${separator}key=${request.apiKey}`;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), request.timeoutMs);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (request.apiKey) {
    headers[request.style === 'openai' ? 'Authorization' : 'x-api-key'] =
      request.style === 'openai' ? `Bearer ${request.apiKey}` : request.apiKey;
  }
  if (request.style === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
  }

  try {
    const body = JSON.stringify(
      useOllamaNativeApi
        ? ollamaRequestBody(request)
        : request.style === 'openai'
          ? openAiRequestBody(request)
          : anthropicRequestBody(request),
    );
    let response: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        response = await fetcher(endpoint, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted || attempt === 1) throw error;
        continue;
      }

      if (response.ok || response.status < 500 || attempt === 1) break;
    }
    if (!response) {
      throw new Error('LLM request failed before receiving a response.');
    }
    if (!response.ok) {
      throw new Error(`LLM request failed (${response.status}).`);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      throw new Error('LLM returned invalid JSON.', { cause: error });
    }

    if (useOllamaNativeApi) return parseOllamaResponse(payload);
    return request.style === 'openai'
      ? parseOpenAiResponse(payload)
      : parseAnthropicResponse(payload);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`LLM request timed out after ${request.timeoutMs} ms.`, {
        cause: error,
      });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export function stripThinkingBlocks(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function extractFirstJsonObject(text: string): string | null {
  const cleaned = stripThinkingBlocks(text);
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < cleaned.length; index += 1) {
    const character = cleaned[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
    } else if (character === '{') {
      if (depth === 0) start = index;
      depth += 1;
    } else if (character === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        return cleaned.slice(start, index + 1);
      }
    }
  }

  return null;
}

export interface OpenAiTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AnthropicTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export function toOpenAiTools(tools: NeutralTool[]): OpenAiTool[] {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.schema,
    },
  }));
}

export function toAnthropicTools(tools: NeutralTool[]): AnthropicTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.schema,
  }));
}

export function toolsForStyle(
  style: LlmApiStyle,
  tools: NeutralTool[],
): OpenAiTool[] | AnthropicTool[] {
  return style === 'openai' ? toOpenAiTools(tools) : toAnthropicTools(tools);
}

function completionEndpoint(baseUrl: string, style: LlmApiStyle): string {
  const normalized = baseUrl.replace(/\/+$/, '');
  // Gemini's OpenAI-compatible endpoint: append chat/completions or messages
  if (normalized.endsWith('/v1beta/openai')) {
    return `${normalized}/${style === 'openai' ? 'chat/completions' : 'messages'}`;
  }
  const versioned = normalized.endsWith('/v1')
    ? normalized
    : `${normalized}/v1`;
  return `${versioned}/${style === 'openai' ? 'chat/completions' : 'messages'}`;
}

function isOllamaBaseUrl(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).port === '11434';
  } catch {
    return false;
  }
}

function ollamaEndpoint(baseUrl: string): string {
  const url = new URL(baseUrl);
  url.pathname = `${url.pathname.replace(/\/v1\/?$/, '').replace(/\/+$/, '')}/api/chat`;
  return url.toString();
}

function openAiRequestBody(request: CompleteRequest): Record<string, unknown> {
  return {
    model: request.model,
    messages: [
      { role: 'system', content: request.system },
      ...request.messages,
    ],
    temperature: request.temperature,
    ...(request.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    // 'think' is not supported by Gemini's OpenAI-compatible endpoint
    ...(request.disableThinking && !request.baseUrl.includes('/v1beta/openai')
      ? { think: false }
      : {}),
    ...(request.disableThinking &&
    request.baseUrl.includes('/v1beta/openai') &&
    /^gemini-(3|4)(?:[.-]|$)/.test(request.model)
      ? {
          reasoning_effort:
            request.model === 'gemini-3.8-flash' ? 'none' : 'low',
        }
      : {}),
    ...(request.tools?.length ? { tools: toOpenAiTools(request.tools) } : {}),
  };
}

function ollamaRequestBody(request: CompleteRequest): Record<string, unknown> {
  return {
    model: request.model,
    messages: [
      { role: 'system', content: request.system },
      ...request.messages,
    ],
    stream: false,
    options: { temperature: request.temperature },
    ...(request.disableThinking !== undefined
      ? { think: !request.disableThinking }
      : {}),
    ...(request.jsonMode ? { format: 'json' } : {}),
    ...(request.tools?.length ? { tools: toOpenAiTools(request.tools) } : {}),
  };
}

function anthropicRequestBody(
  request: CompleteRequest,
): Record<string, unknown> {
  return {
    model: request.model,
    system: request.system,
    messages: request.messages,
    max_tokens: 4_096,
    temperature: request.temperature,
    ...(request.tools?.length
      ? { tools: toAnthropicTools(request.tools) }
      : {}),
  };
}

function parseOpenAiResponse(payload: unknown): LlmCompletion {
  const parsed = openAiResponseSchema.safeParse(payload);
  if (!parsed.success)
    throw new Error('LLM response did not match the OpenAI schema.');

  const message = parsed.data.choices[0].message;
  const toolCalls = (message.tool_calls ?? []).map((call) => {
    let input: unknown;
    try {
      input = JSON.parse(call.function.arguments);
    } catch (error) {
      throw new Error('LLM returned invalid tool-call JSON.', { cause: error });
    }
    return { name: call.function.name, input };
  });

  return { text: message.content ?? '', toolCalls };
}

function parseOllamaResponse(payload: unknown): LlmCompletion {
  const parsed = ollamaResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error('Ollama response did not match the chat schema.');
  }

  const toolCalls = (parsed.data.message.tool_calls ?? []).map((call) => {
    const rawInput = call.function.arguments;
    let input = rawInput;
    if (typeof rawInput === 'string') {
      try {
        input = JSON.parse(rawInput);
      } catch (error) {
        throw new Error('Ollama returned invalid tool-call JSON.', {
          cause: error,
        });
      }
    }
    return { name: call.function.name, input };
  });

  return { text: parsed.data.message.content ?? '', toolCalls };
}

function parseAnthropicResponse(payload: unknown): LlmCompletion {
  const parsed = anthropicResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error('LLM response did not match the Anthropic schema.');
  }

  const text = parsed.data.content
    .filter((block) => block.type === 'text' && block.text !== undefined)
    .map((block) => block.text ?? '')
    .join('');
  const toolCalls = parsed.data.content
    .filter((block) => block.type === 'tool_use' && block.name !== undefined)
    .map((block) => ({ name: block.name ?? '', input: block.input }));

  return { text, toolCalls };
}
