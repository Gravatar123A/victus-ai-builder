/** OpenAI-compatible chat types shared by the DeepSeek client and the pipeline. */

export type Role = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: Role;
  content: string | null;
  name?: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
  /**
   * DeepSeek requires the reasoning trace to be echoed back on the next turn when thinking and tool
   * calls are combined, otherwise the API returns 400. The orchestrator threads this through.
   */
  reasoning_content?: string;
}

export interface ToolFunctionSpec {
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

export interface ToolDefinition {
  type: 'function';
  function: ToolFunctionSpec;
}

export interface ResponseFormat {
  type: 'text' | 'json_object';
}

export interface ThinkingConfig {
  type: 'enabled' | 'disabled';
}

export interface ChatParams {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  toolChoice?: 'none' | 'auto' | { type: 'function'; function: { name: string } };
  responseFormat?: ResponseFormat;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  thinking?: ThinkingConfig;
  reasoningEffort?: 'low' | 'high' | 'max';
  /** Stable id used to isolate the server-side KV cache / scheduling on DeepSeek. */
  userId?: string;
  signal?: AbortSignal;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
  reasoningTokens: number;
}

export interface ChatResult {
  content: string;
  reasoningContent?: string;
  toolCalls: ToolCall[];
  finishReason: string;
  model: string;
  usage: Usage;
  /** Raw assistant message, ready to append to the conversation (keeps reasoning_content + tool_calls). */
  message: ChatMessage;
}

export type StreamEvent =
  | { type: 'content'; delta: string }
  | { type: 'reasoning'; delta: string }
  | { type: 'tool_call'; index: number; id?: string; name?: string; argumentsDelta?: string }
  | { type: 'done'; result: ChatResult };

export function emptyUsage(): Usage {
  return {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cacheHitTokens: 0,
    cacheMissTokens: 0,
    reasoningTokens: 0,
  };
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    cacheHitTokens: a.cacheHitTokens + b.cacheHitTokens,
    cacheMissTokens: a.cacheMissTokens + b.cacheMissTokens,
    reasoningTokens: a.reasoningTokens + b.reasoningTokens,
  };
}
