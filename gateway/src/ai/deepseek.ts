import { Logger } from 'pino';
import { upstream } from '../errors.js';
import {
  ChatMessage,
  ChatParams,
  ChatResult,
  StreamEvent,
  ToolCall,
  Usage,
  emptyUsage,
} from './types.js';

export interface DeepSeekOptions {
  apiKey: string;
  baseUrl: string;
  /** Override fetch for tests. */
  fetchImpl?: typeof fetch;
  logger?: Logger;
  timeoutMs?: number;
  maxRetries?: number;
  /** Injectable sleep, so retry tests do not actually wait. */
  sleepImpl?: (ms: number) => Promise<void>;
}

interface RawToolCallDelta {
  index: number;
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface RawChoice {
  index: number;
  message?: {
    role: string;
    content: string | null;
    reasoning_content?: string;
    tool_calls?: RawToolCallDelta[];
  };
  delta?: {
    role?: string;
    content?: string | null;
    reasoning_content?: string | null;
    tool_calls?: RawToolCallDelta[];
  };
  finish_reason?: string | null;
}

interface RawResponse {
  id: string;
  model: string;
  choices: RawChoice[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

/**
 * Thin, dependency-free client for DeepSeek's OpenAI-compatible `/chat/completions`.
 *
 * Guarantees:
 *  - bounded retries with exponential backoff + jitter, honouring `Retry-After`;
 *  - a hard per-request timeout (AbortController);
 *  - streaming SSE parsing that reassembles content, reasoning_content and tool-call fragments;
 *  - usage extraction, including DeepSeek's explicit cache hit/miss token counters.
 */
export class DeepSeekClient {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: DeepSeekOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.maxRetries = opts.maxRetries ?? 3;
    this.sleep = opts.sleepImpl ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async chat(params: ChatParams): Promise<ChatResult> {
    const raw = await this.request(params, false);
    const choice = (raw as RawResponse).choices[0];
    return this.toResult(raw as RawResponse, choice, false);
  }

  /** Stream a completion, invoking `onEvent` for each delta; resolves with the assembled result. */
  async chatStream(params: ChatParams, onEvent: (ev: StreamEvent) => void): Promise<ChatResult> {
    return this.requestStream(params, onEvent);
  }

  // ------------------------------------------------------------------ transport

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.opts.apiKey}`,
    };
  }

  private body(params: ChatParams, stream: boolean): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages,
      stream,
    };
    if (stream) {
      body.stream_options = { include_usage: true };
    }
    if (params.tools?.length) {
      body.tools = params.tools;
      body.tool_choice = params.toolChoice ?? 'auto';
    }
    if (params.responseFormat) {
      body.response_format = params.responseFormat;
    }
    if (params.temperature !== undefined) {
      body.temperature = params.temperature;
    }
    if (params.topP !== undefined) {
      body.top_p = params.topP;
    }
    // Compatible providers may reserve the model's entire output window when this is omitted.
    body.max_tokens = params.maxTokens ?? 8192;
    if (params.thinking) {
      body.thinking = params.thinking;
    }
    if (params.reasoningEffort) {
      body.reasoning_effort = params.reasoningEffort;
    }
    return body;
  }

  private async request(params: ChatParams, stream: boolean): Promise<unknown> {
    const url = `${this.opts.baseUrl}/chat/completions`;
    let attempt = 0;
    let lastErr: unknown;
    while (attempt <= this.maxRetries) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      const signal = params.signal ? anySignal([params.signal, controller.signal]) : controller.signal;
      try {
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify(this.body(params, stream)),
          signal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          if (RETRYABLE_STATUS.has(res.status) && attempt < this.maxRetries) {
            await this.backoff(attempt, res.headers.get('retry-after'), params.signal);
            attempt++;
            continue;
          }
          throw providerError(res.status, text);
        }
        return await res.json();
      } catch (err) {
        lastErr = err;
        if (err instanceof Error && err.name === 'AbortError' && params.signal?.aborted) {
          throw err; // caller cancelled — do not retry
        }
        const timedOut = err instanceof Error && err.name === 'AbortError';
        if (attempt < this.maxRetries && (timedOut || isRetryableError(err))) {
          await this.backoff(attempt, null, params.signal);
          attempt++;
          continue;
        }
        throw timedOut
          ? upstream('DeepSeek request timed out', { timeoutMs: this.timeoutMs })
          : err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw upstream('DeepSeek request failed after retries', { cause: lastErr });
  }

  private async requestStream(
    params: ChatParams,
    onEvent: (ev: StreamEvent) => void,
  ): Promise<ChatResult> {
    const url = `${this.opts.baseUrl}/chat/completions`;
    let attempt = 0;
    let lastErr: unknown;
    while (attempt <= this.maxRetries) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      const signal = params.signal ? anySignal([params.signal, controller.signal]) : controller.signal;
      try {
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify(this.body(params, true)),
          signal,
        });
        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '');
          if (RETRYABLE_STATUS.has(res.status) && attempt < this.maxRetries) {
            await this.backoff(attempt, res.headers.get('retry-after'), params.signal);
            attempt++;
            continue;
          }
          throw providerError(res.status, text);
        }
        const result = await this.consumeStream(res.body, onEvent);
        onEvent({ type: 'done', result });
        return result;
      } catch (err) {
        lastErr = err;
        if (err instanceof Error && err.name === 'AbortError' && params.signal?.aborted) {
          throw err;
        }
        const timedOut = err instanceof Error && err.name === 'AbortError';
        if (attempt < this.maxRetries && (timedOut || isRetryableError(err))) {
          await this.backoff(attempt, null, params.signal);
          attempt++;
          continue;
        }
        throw timedOut
          ? upstream('DeepSeek stream timed out', { timeoutMs: this.timeoutMs })
          : err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw upstream('DeepSeek stream failed after retries', { cause: lastErr });
  }

  private async consumeStream(
    body: ReadableStream<Uint8Array>,
    onEvent: (ev: StreamEvent) => void,
  ): Promise<ChatResult> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let reasoning = '';
    const toolCalls: (ToolCall & { argsBuffer: string })[] = [];
    let finishReason = '';
    let model = '';
    let usage = emptyUsage();

    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let nlIndex: number;
      while ((nlIndex = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nlIndex).trim();
        buffer = buffer.slice(nlIndex + 1);
        if (!line.startsWith('data:')) {
          continue;
        }
        const data = line.slice(5).trim();
        if (data === '[DONE]') {
          continue;
        }
        let chunk: RawResponse;
        try {
          chunk = JSON.parse(data) as RawResponse;
        } catch {
          continue; // tolerate a partial/corrupt line rather than aborting the stream
        }
        model = chunk.model || model;
        if (chunk.usage) {
          usage = readUsage(chunk.usage);
        }
        const choice = chunk.choices?.[0];
        if (!choice) {
          continue;
        }
        if (choice.finish_reason) {
          finishReason = choice.finish_reason;
        }
        const delta = choice.delta;
        if (!delta) {
          continue;
        }
        if (delta.content) {
          content += delta.content;
          onEvent({ type: 'content', delta: delta.content });
        }
        if (delta.reasoning_content) {
          reasoning += delta.reasoning_content;
          onEvent({ type: 'reasoning', delta: delta.reasoning_content });
        }
        for (const tc of delta.tool_calls ?? []) {
          const slot = (toolCalls[tc.index] ??= {
            id: tc.id ?? '',
            type: 'function',
            function: { name: '', arguments: '' },
            argsBuffer: '',
          });
          if (tc.id) {
            slot.id = tc.id;
          }
          if (tc.function?.name) {
            slot.function.name = tc.function.name;
          }
          if (tc.function?.arguments) {
            slot.function.arguments += tc.function.arguments;
            onEvent({
              type: 'tool_call',
              index: tc.index,
              id: tc.id,
              name: tc.function.name,
              argumentsDelta: tc.function.arguments,
            });
          }
        }
      }
    }

    const message: ChatMessage = {
      role: 'assistant',
      content: content || null,
      ...(reasoning ? { reasoning_content: reasoning } : {}),
      ...(toolCalls.length
        ? { tool_calls: toolCalls.map(({ argsBuffer: _ignore, ...rest }) => rest) }
        : {}),
    };
    return {
      content,
      ...(reasoning ? { reasoningContent: reasoning } : {}),
      toolCalls: toolCalls.map(({ argsBuffer: _ignore, ...rest }) => rest),
      finishReason: finishReason || 'stop',
      model,
      usage,
      message,
    };
  }

  private toResult(raw: RawResponse, choice: RawChoice | undefined, _stream: boolean): ChatResult {
    const message = choice?.message;
    const content = message?.content ?? '';
    const reasoning = message?.reasoning_content;
    const toolCalls: ToolCall[] = (message?.tool_calls ?? []).map((tc, i) => ({
      id: tc.id ?? `call_${i}`,
      type: 'function',
      function: { name: tc.function?.name ?? '', arguments: tc.function?.arguments ?? '{}' },
    }));
    return {
      content,
      ...(reasoning ? { reasoningContent: reasoning } : {}),
      toolCalls,
      finishReason: choice?.finish_reason ?? 'stop',
      model: raw.model,
      usage: readUsage(raw.usage),
      message: {
        role: 'assistant',
        content: content || null,
        ...(reasoning ? { reasoning_content: reasoning } : {}),
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      },
    };
  }

  private async backoff(attempt: number, retryAfter: string | null, signal?: AbortSignal): Promise<void> {
    let ms = Math.min(30_000, 500 * 2 ** attempt);
    ms += Math.floor(Math.random() * 250);
    if (retryAfter) {
      const secs = Number(retryAfter);
      if (Number.isFinite(secs) && secs > 0) {
        ms = Math.min(60_000, secs * 1000);
      }
    }
    this.opts.logger?.warn({ attempt, ms }, 'deepseek retry backoff');
    if (signal?.aborted) {
      return;
    }
    await this.sleep(ms);
  }
}

function providerError(status: number, text: string): Error {
  if (status === 402) {
    return upstream('The AI provider has insufficient credits or has reached its spending limit. Ask the server administrator to fund the configured provider account or update its credentials.', { status });
  }
  return upstream(`AI provider ${status}: ${text.slice(0, 500)}`, { status });
}

function readUsage(u: RawResponse['usage']): Usage {
  if (!u) {
    return emptyUsage();
  }
  const prompt = u.prompt_tokens ?? 0;
  const completion = u.completion_tokens ?? 0;
  const hit = u.prompt_cache_hit_tokens ?? 0;
  const miss = u.prompt_cache_miss_tokens ?? Math.max(0, prompt - hit);
  return {
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: u.total_tokens ?? prompt + completion,
    cacheHitTokens: hit,
    cacheMissTokens: miss,
    reasoningTokens: u.completion_tokens_details?.reasoning_tokens ?? 0,
  };
}

function isRetryableError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    // `upstream()` reports the gateway's own HTTP status (always 502) and stashes the *upstream*
    // status in `details.status`; prefer that so a DeepSeek 401/422 is never retried.
    const details = (err as { details?: { status?: unknown } }).details;
    const upstreamStatus = typeof details?.status === 'number' ? details.status : undefined;
    if (upstreamStatus !== undefined) {
      return RETRYABLE_STATUS.has(upstreamStatus);
    }
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number') {
      return RETRYABLE_STATUS.has(status);
    }
  }
  // Network-level failures (fetch throws TypeError / ECONNRESET) are retryable; aborts are handled
  // by the caller separately.
  return err instanceof TypeError || (err instanceof Error && /socket|ECONN|network/i.test(err.message));
}

/** Combine multiple AbortSignals into one (Node 20+ has AbortSignal.any, kept explicit for clarity). */
function anySignal(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any(signals);
  }
  const controller = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener('abort', () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}
