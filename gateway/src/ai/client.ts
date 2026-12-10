import type { ChatParams, ChatResult, StreamEvent } from './types.js';

/**
 * The seam the pipeline depends on. {@link DeepSeekClient} is the production implementation; tests
 * inject a fake so the whole pipeline can run against scripted model output with no network.
 */
export interface AiClient {
  chat(params: ChatParams): Promise<ChatResult>;
  chatStream(params: ChatParams, onEvent: (ev: StreamEvent) => void): Promise<ChatResult>;
}
