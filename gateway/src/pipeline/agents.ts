import type { Logger } from 'pino';
import type { AiClient } from '../ai/client.js';
import { tryParseJson } from '../ai/json.js';
import { sanitizeUntrusted, type PromptLibrary } from '../ai/prompts.js';
import { addUsage, emptyUsage, type ChatMessage, type Usage } from '../ai/types.js';
import type { BuildOp, Intent, PlanSpec, Section, Bounds, Palette } from '../dsl/types.js';
import type { EmitFn } from './events.js';

export interface Models {
  builder: string;
  planner: string;
}

export interface AgentDeps {
  ai: AiClient;
  prompts: PromptLibrary;
  models: Models;
  logger?: Logger;
}

export interface AgentResult<T> {
  value: T | null;
  raw: string;
  usage: Usage;
}

const INTENT_ENUM: Intent[] = [
  'new',
  'modify',
  'replace',
  'delete',
  'decorate',
  'terraform',
  'repair',
  'explain',
  'expand',
];

/**
 * The AI agents behind the pipeline stages. Each returns the parsed value plus the token usage it
 * consumed, so the orchestrator can attribute cost precisely. Nothing here executes model output as
 * code or commands — everything is parsed as data and validated downstream.
 */
export class Agents {
  constructor(private readonly deps: AgentDeps) {}

  /** Cheap intent classifier. Falls back to `new` when the answer is unusable. */
  async routeIntent(prompt: string, opts: { userId?: string; signal?: AbortSignal } = {}): Promise<AgentResult<Intent>> {
    const system =
      'You are an intent router. Reply with ONLY JSON {"intent":"<value>"} where <value> is one of: ' +
      `${INTENT_ENUM.join(', ')}. No prose.`;
    const user = `Classify the player's request:\n${sanitizeUntrusted(prompt)}`;
    const res = await this.jsonCall<{ intent?: string }>({
      model: this.deps.models.builder,
      system,
      user,
      thinking: false,
      maxTokens: 256,
      userId: opts.userId,
      signal: opts.signal,
    });
    const intent = res.value?.intent && INTENT_ENUM.includes(res.value.intent as Intent)
      ? (res.value.intent as Intent)
      : 'new';
    return { value: intent, raw: res.raw, usage: res.usage };
  }

  /** Planner stage: natural language → PlanSpec. */
  async plan(
    prompt: string,
    limits: { maxBlocks: number; maxHeight: number; worldMinY: number; worldMaxY: number; context: string },
    opts: { userId?: string; signal?: AbortSignal } = {},
  ): Promise<AgentResult<PlanSpec>> {
    const rendered = this.deps.prompts.render('planner', 'v1', {
      USER_REQUEST: sanitizeUntrusted(prompt),
      MAX_BLOCKS: String(limits.maxBlocks),
      MAX_HEIGHT: String(limits.maxHeight),
      WORLD_MIN_Y: String(limits.worldMinY),
      WORLD_MAX_Y: String(limits.worldMaxY),
      CONTEXT: limits.context || '(none)',
    });
    return this.jsonCall<PlanSpec>(
      {
        model: this.deps.models.planner,
        system: rendered.system,
        user: rendered.user,
        thinking: true,
        reasoningEffort: 'high',
        userId: opts.userId,
        signal: opts.signal,
        maxTokens: 16_000,
      },
      { repairSchemaHint: 'PlanSpec' },
    );
  }

  /** Section builder stage: one section → ops. Thinking disabled; JSON output. */
  async buildSection(
    plan: PlanSpec,
    section: Section,
    feedback: string[],
    opts: { userId?: string; signal?: AbortSignal } = {},
  ): Promise<AgentResult<{ section?: string; ops: BuildOp[] }>> {
    const rendered = this.deps.prompts.render('section-builder', 'v1', {
      PLAN_JSON: JSON.stringify({ name: plan.name, intent: plan.intent, footprint: plan.footprint, palette: plan.palette }),
      STYLE_BIBLE_JSON: JSON.stringify(plan.styleBible ?? {}),
      PALETTE_JSON: JSON.stringify(plan.palette ?? {}),
      SECTION_JSON: JSON.stringify(section),
      VALIDATION_ERRORS: feedback.length ? feedback.join('\n') : '(none)',
    });
    return this.jsonCall<{ section?: string; ops: BuildOp[] }>(
      {
        model: this.deps.models.builder,
        system: rendered.system,
        user: rendered.user,
        thinking: false,
        userId: opts.userId,
        signal: opts.signal,
        maxTokens: 16_000,
      },
      { repairSchemaHint: 'section ops' },
    );
  }

  /** Editor stage: a targeted diff for an existing structure. */
  async edit(
    prompt: string,
    context: {
      region: Bounds;
      palette: Palette;
      features: unknown;
      layerSlices: string;
      paletteKeys: string[];
    },
    opts: { userId?: string; signal?: AbortSignal } = {},
  ): Promise<AgentResult<{ mode?: string; targets?: string[]; ops: BuildOp[]; notes?: string[] }>> {
    const rendered = this.deps.prompts.render('editor', 'v1', {
      REGION_JSON: JSON.stringify(context.region),
      PALETTE_JSON: JSON.stringify(context.palette),
      FEATURES_JSON: JSON.stringify(context.features),
      LAYER_SLICES: context.layerSlices,
      USER_REQUEST: sanitizeUntrusted(prompt),
      BOUNDS_JSON: JSON.stringify(context.region),
      PALETTE_KEYS: context.paletteKeys.join(', '),
    });
    return this.jsonCall<{ mode?: string; targets?: string[]; ops: BuildOp[]; notes?: string[] }>({
      model: this.deps.models.builder,
      system: rendered.system,
      user: rendered.user,
      thinking: false,
      userId: opts.userId,
      signal: opts.signal,
      maxTokens: 8_000,
    });
  }

  /** Critic stage: scan → issues + fix ops. */
  async critique(
    bounds: Bounds,
    palette: Palette,
    overhangs: unknown,
    scan: unknown,
    iteration: number,
    maxIterations: number,
    opts: { userId?: string; signal?: AbortSignal } = {},
  ): Promise<AgentResult<{ issues?: unknown[]; fix_ops?: BuildOp[]; notes?: string[] }>> {
    const rendered = this.deps.prompts.render('critic', 'v1', {
      BOUNDS_JSON: JSON.stringify(bounds),
      PALETTE_JSON: JSON.stringify(palette),
      OVERRHANGS_JSON: JSON.stringify(overhangs),
      SCAN_JSON: JSON.stringify(scan),
      ITERATION: String(iteration),
      MAX_ITERATIONS: String(maxIterations),
    });
    return this.jsonCall<{ issues?: unknown[]; fix_ops?: BuildOp[]; notes?: string[] }>(
      {
        model: this.deps.models.planner,
        system: rendered.system,
        user: rendered.user,
        thinking: true,
        reasoningEffort: 'high',
        userId: opts.userId,
        signal: opts.signal,
        maxTokens: 8_000,
      },
      { repairSchemaHint: 'critic result' },
    );
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Call the model expecting JSON, with one JSON-repair pass when the first parse fails. DeepSeek's
   * JSON mode can return blank content; a blank first attempt is retried once before repairing.
   */
  private async jsonCall<T>(
    params: {
      model: string;
      system: string;
      user: string;
      thinking?: boolean;
      reasoningEffort?: 'low' | 'high' | 'max';
      userId?: string;
      signal?: AbortSignal;
      maxTokens?: number;
    },
    opts: { repairSchemaHint?: string } = {},
  ): Promise<AgentResult<T>> {
    const messages: ChatMessage[] = [
      { role: 'system', content: params.system },
      { role: 'user', content: params.user },
    ];
    let usage = emptyUsage();
    const call = async (extraUser?: string): Promise<{ raw: string; usage: Usage }> => {
      const msgs = extraUser ? [...messages, { role: 'user' as const, content: extraUser }] : messages;
      const res = await this.deps.ai.chat({
        model: params.model,
        messages: msgs,
        responseFormat: { type: 'json_object' },
        thinking: params.thinking === undefined ? undefined : { type: params.thinking ? 'enabled' : 'disabled' },
        reasoningEffort: params.reasoningEffort,
        userId: params.userId,
        signal: params.signal,
        maxTokens: params.maxTokens,
      });
      return { raw: res.content, usage: res.usage };
    };

    let { raw, usage: u1 } = await call();
    usage = addUsage(usage, u1);
    let parsed = tryParseJson<T>(raw);
    if (parsed === null && raw.trim() === '') {
      // Blank JSON-mode content: one retry with an explicit nudge.
      const retry = await call('Return ONLY the JSON object now.');
      raw = retry.raw;
      usage = addUsage(usage, retry.usage);
      parsed = tryParseJson<T>(raw);
    }
    if (parsed === null) {
      const repaired = await this.repairJson(raw, opts.repairSchemaHint ?? 'JSON', params);
      usage = addUsage(usage, repaired.usage);
      parsed = tryParseJson<T>(repaired.raw);
      raw = repaired.raw;
    }
    if (parsed === null) {
      this.deps.logger?.warn({ model: params.model }, 'model output was not parseable as JSON after repair');
    }
    return { value: parsed, raw, usage };
  }

  private async repairJson(
    broken: string,
    schemaHint: string,
    inherit: { userId?: string; signal?: AbortSignal; thinking?: boolean; reasoningEffort?: 'low' | 'high' | 'max' },
  ): Promise<{ raw: string; usage: Usage }> {
    const rendered = this.deps.prompts.render('json-repair', 'v1', {
      SCHEMA_HINT: schemaHint,
      PARSE_ERROR: 'JSON.parse threw',
      BROKEN_JSON: broken.slice(0, 20_000),
    });
    try {
      const res = await this.deps.ai.chat({
        model: this.deps.models.builder,
        messages: [
          { role: 'system', content: rendered.system },
          { role: 'user', content: rendered.user },
        ],
        responseFormat: { type: 'json_object' },
        thinking: { type: 'disabled' },
        userId: inherit.userId,
        signal: inherit.signal,
      });
      return { raw: res.content, usage: res.usage };
    } catch (err) {
      this.deps.logger?.warn({ err }, 'json repair call failed');
      return { raw: broken, usage: emptyUsage() };
    }
  }
}
