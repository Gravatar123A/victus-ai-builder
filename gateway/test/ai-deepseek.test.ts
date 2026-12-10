import { describe, expect, it } from 'vitest';
import { DeepSeekClient } from '../src/ai/deepseek.js';
import type { ChatParams } from '../src/ai/types.js';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? headers[k] ?? null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function streamResponse(chunks: string[], status = 200, headers: Record<string, string> = {}) {
  const encoder = new TextEncoder();
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? headers[k] ?? null },
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        for (const c of chunks) {
          controller.enqueue(encoder.encode(c));
        }
        controller.close();
      },
    }),
    text: async () => chunks.join(''),
  };
}

const noSleep = async () => undefined;

const baseParams: ChatParams = {
  model: 'deepseek-flash',
  messages: [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'hi' },
  ],
};

describe('DeepSeekClient.chat', () => {
  it('reports insufficient provider funding without retrying or exposing the raw response', async () => {
    let calls = 0;
    const client = new DeepSeekClient({ apiKey: 'sk-test', baseUrl: 'https://provider.example',
      sleepImpl: noSleep, fetchImpl: (async () => {
        calls++;
        return jsonResponse({ error: { message: 'billing account internal identifier' } }, 402);
      }) as unknown as typeof fetch });
    await expect(client.chat(baseParams)).rejects.toThrow(/insufficient credits/);
    expect(calls).toBe(1);
  });

  it('preserves an explicitly bounded output request', async () => {
    let maxTokens = 0;
    const client = new DeepSeekClient({ apiKey: 'sk-test', baseUrl: 'https://provider.example',
      fetchImpl: (async (_url: string, init: RequestInit) => {
        maxTokens = JSON.parse(String(init.body)).max_tokens;
        return jsonResponse({ id: 'c', model: 'test', choices: [{ index: 0, message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }] });
      }) as unknown as typeof fetch });
    await client.chat({ ...baseParams, maxTokens: 256 });
    expect(maxTokens).toBe(256);
  });

  it('parses a non-streaming completion with usage + reasoning tokens', async () => {
    let seenUrl = '';
    let seenAuth = '';
    let seenBody = '';
    const client = new DeepSeekClient({
      apiKey: 'sk-test',
      baseUrl: 'https://api.deepseek.com',
      sleepImpl: noSleep,
      fetchImpl: (async (url: string, init: RequestInit) => {
        seenUrl = String(url);
        seenAuth = String((init.headers as Record<string, string>).authorization);
        seenBody = String(init.body);
        return jsonResponse({
          id: 'cmpl_1',
          model: 'deepseek-flash',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: '{"ok":true}' },
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: 100,
            completion_tokens: 20,
            total_tokens: 120,
            prompt_cache_hit_tokens: 80,
            prompt_cache_miss_tokens: 20,
            completion_tokens_details: { reasoning_tokens: 7 },
          },
        });
      }) as unknown as typeof fetch,
    });

    const res = await client.chat(baseParams);
    expect(seenUrl).toBe('https://api.deepseek.com/chat/completions');
    expect(seenAuth).toBe('Bearer sk-test');
    expect(JSON.parse(seenBody).stream).toBe(false);
    expect(JSON.parse(seenBody).max_tokens).toBe(8192);
    expect(res.content).toBe('{"ok":true}');
    expect(res.usage.totalTokens).toBe(120);
    expect(res.usage.cacheHitTokens).toBe(80);
    expect(res.usage.reasoningTokens).toBe(7);
  });

  it('retries on a 429 honouring retry-after, then succeeds', async () => {
    let calls = 0;
    let slept: number[] = [];
    const client = new DeepSeekClient({
      apiKey: 'sk',
      baseUrl: 'https://api.deepseek.com',
      sleepImpl: async (ms) => void slept.push(ms),
      fetchImpl: (async () => {
        calls++;
        if (calls === 1) {
          return jsonResponse({ error: 'slow down' }, 429, { 'retry-after': '2' });
        }
        return jsonResponse({
          id: 'c',
          model: 'deepseek-flash',
          choices: [{ index: 0, message: { role: 'assistant', content: 'done' }, finish_reason: 'stop' }],
        });
      }) as unknown as typeof fetch,
    });

    const res = await client.chat(baseParams);
    expect(calls).toBe(2);
    expect(slept[0]).toBe(2000);
    expect(res.content).toBe('done');
  });

  it('does not retry a 401', async () => {
    let calls = 0;
    const client = new DeepSeekClient({
      apiKey: 'sk',
      baseUrl: 'https://api.deepseek.com',
      sleepImpl: noSleep,
      fetchImpl: (async () => {
        calls++;
        return jsonResponse({ error: 'bad key' }, 401);
      }) as unknown as typeof fetch,
    });
    await expect(client.chat(baseParams)).rejects.toThrow(/401/);
    expect(calls).toBe(1);
  });
});

describe('DeepSeekClient.chatStream', () => {
  it('reassembles content, reasoning and tool calls from SSE', async () => {
    const chunks = [
      'data: {"id":"c","model":"deepseek-flash","choices":[{"index":0,"delta":{"reasoning_content":"thinking "}}]}\n\n',
      'data: {"choices":[{"index":0,"delta":{"content":"{\\"a\\":"}}]}\n\n',
      'data: {"choices":[{"index":0,"delta":{"content":"1}"},"finish_reason":"stop"}]}\n\n',
      'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"emit_plan"}}]}}]}\n\n',
      'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"x\\":1}"}}]}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":50,"completion_tokens":10,"total_tokens":60,"prompt_cache_hit_tokens":40}}\n\n',
      'data: [DONE]\n\n',
    ];
    const client = new DeepSeekClient({
      apiKey: 'sk',
      baseUrl: 'https://api.deepseek.com',
      sleepImpl: noSleep,
      fetchImpl: (async () => streamResponse(chunks)) as unknown as typeof fetch,
    });

    const events: string[] = [];
    const res = await client.chatStream(baseParams, (ev) => events.push(ev.type));
    expect(res.content).toBe('{"a":1}');
    expect(res.reasoningContent).toBe('thinking ');
    expect(res.toolCalls).toHaveLength(1);
    expect(res.toolCalls[0]!.function.name).toBe('emit_plan');
    expect(res.toolCalls[0]!.function.arguments).toBe('{"x":1}');
    expect(res.usage.totalTokens).toBe(60);
    expect(res.usage.cacheHitTokens).toBe(40);
    expect(events).toContain('reasoning');
    expect(events).toContain('content');
    expect(events).toContain('tool_call');
    expect(events.at(-1)).toBe('done');
  });

  it('tolerates a corrupt SSE line without aborting the stream', async () => {
    const chunks = [
      'data: {"choices":[{"index":0,"delta":{"content":"ok"}}]}\n\n',
      'data: {not json}\n\n',
      'data: [DONE]\n\n',
    ];
    const client = new DeepSeekClient({
      apiKey: 'sk',
      baseUrl: 'https://api.deepseek.com',
      sleepImpl: noSleep,
      fetchImpl: (async () => streamResponse(chunks)) as unknown as typeof fetch,
    });
    const res = await client.chatStream(baseParams, () => undefined);
    expect(res.content).toBe('ok');
  });
});
