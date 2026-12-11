import { describe, expect, it, vi } from 'vitest';
import {
  complete,
  extractFirstJsonObject,
  stripThinkingBlocks,
} from '../../../backend/supabase/functions/_shared/llm';

describe('backend LLM adapter', () => {
  it('strips Qwen thinking blocks and extracts JSON with nested braces safely', () => {
    const text =
      '<think>internal notes</think>prefix {"specs":[{"value":"brace } in text"}],"mismatches":[]} trailing';

    expect(stripThinkingBlocks(text)).toContain('"specs"');
    expect(extractFirstJsonObject(text)).toBe(
      '{"specs":[{"value":"brace } in text"}],"mismatches":[]}',
    );
  });

  it('uses the OpenAI-compatible JSON completion contract', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            { message: { content: '<think>notes</think>{"specs":[]}' } },
          ],
        }),
        { status: 200 },
      ),
    );

    const result = await complete(
      {
        style: 'openai',
        baseUrl: 'https://api.example.test/v1',
        model: 'qwen3.6:35b',
        system: 'Extract only supplied facts.',
        messages: [{ role: 'user', content: '{"title":"Test"}' }],
        temperature: 0,
        jsonMode: true,
        disableThinking: true,
        timeoutMs: 1_000,
      },
      fetcher,
    );

    expect(result.text).toBe('<think>notes</think>{"specs":[]}');
    expect(result.toolCalls).toEqual([]);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      'https://api.example.test/v1/chat/completions',
    );
    const body = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body));
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.think).toBe(false);
  });

  it('uses Ollama native chat for the local Qwen endpoint', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          message: {
            role: 'assistant',
            content: 'I updated your checklist.',
            tool_calls: [
              {
                function: {
                  name: 'update_criteria',
                  arguments: { productType: 'pan', criteria: [] },
                },
              },
            ],
          },
          done: true,
        }),
        { status: 200 },
      ),
    );

    const result = await complete(
      {
        style: 'openai',
        baseUrl: 'http://127.0.0.1:11434/v1',
        model: 'qwen3.6:35b',
        system: 'Use the tool when appropriate.',
        messages: [{ role: 'user', content: 'A frying pan.' }],
        temperature: 0.4,
        disableThinking: true,
        tools: [
          {
            name: 'update_criteria',
            description: 'Update criteria.',
            schema: { type: 'object' },
          },
        ],
        timeoutMs: 1_000,
      },
      fetcher,
    );

    expect(result).toEqual({
      text: 'I updated your checklist.',
      toolCalls: [
        {
          name: 'update_criteria',
          input: { productType: 'pan', criteria: [] },
        },
      ],
    });
    expect(fetcher.mock.calls[0]?.[0]).toBe('http://127.0.0.1:11434/api/chat');
    const body = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      stream: false,
      think: false,
      options: { temperature: 0.4 },
    });
    expect(body.tools).toEqual([
      {
        type: 'function',
        function: {
          name: 'update_criteria',
          description: 'Update criteria.',
          parameters: { type: 'object' },
        },
      },
    ]);
  });

  it('uses supported reasoning settings for Gemini when reduced thinking is enabled', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(
        async () =>
          new Response(
            JSON.stringify({ choices: [{ message: { content: 'ready' } }] }),
            { status: 200 },
          ),
      );
    const request = {
      style: 'openai' as const,
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-3.8-flash',
      system: 'Be concise.',
      messages: [{ role: 'user' as const, content: 'Reply ready.' }],
      temperature: 0,
      timeoutMs: 1_000,
    };

    await complete({ ...request, disableThinking: true }, fetcher);
    await complete({ ...request, disableThinking: false }, fetcher);
    await complete(
      { ...request, model: 'gemini-2.5-pro', disableThinking: true },
      fetcher,
    );
    await complete(
      { ...request, model: 'gemini-3-flash', disableThinking: true },
      fetcher,
    );

    const bodies = fetcher.mock.calls.map((call) =>
      JSON.parse(String(call[1]?.body)),
    );
    expect(bodies[0].reasoning_effort).toBe('none');
    expect(bodies[0].think).toBeUndefined();
    expect(bodies[1].reasoning_effort).toBeUndefined();
    expect(bodies[2].reasoning_effort).toBeUndefined();
    expect(bodies[3].reasoning_effort).toBe('low');
  });

  it('retries one transient server error', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('temporary error', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'ready' } }],
          }),
          { status: 200 },
        ),
      );

    const result = await complete(
      {
        style: 'openai',
        baseUrl: 'https://api.example.test',
        model: 'test-model',
        system: 'Be concise.',
        messages: [{ role: 'user', content: 'Reply ready.' }],
        temperature: 0,
        timeoutMs: 1_000,
      },
      fetcher,
    );

    expect(result).toEqual({ text: 'ready', toolCalls: [] });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('normalizes Anthropic text and tool-use responses', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [
            { type: 'text', text: '{"specs":[]}' },
            {
              type: 'tool_use',
              name: 'update_criteria',
              input: { criteria: [] },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const result = await complete(
      {
        style: 'anthropic',
        baseUrl: 'https://api.example.test',
        apiKey: 'not-a-real-key',
        model: 'test-model',
        system: 'System prompt',
        messages: [{ role: 'user', content: 'User prompt' }],
        temperature: 0,
        tools: [
          {
            name: 'update_criteria',
            description: 'Update criteria.',
            schema: { type: 'object' },
          },
        ],
        timeoutMs: 1_000,
      },
      fetcher,
    );

    expect(result).toEqual({
      text: '{"specs":[]}',
      toolCalls: [{ name: 'update_criteria', input: { criteria: [] } }],
    });
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      'https://api.example.test/v1/messages',
    );
  });
});
