# DeepSeek API notes (verified against api-docs.deepseek.com, 2026-12-10)

These are the facts the gateway is coded against. Do not "correct" them from memory — re-verify at
`https://api-docs.deepseek.com` before changing.

## Endpoint & models

| Param | Value |
|-------|-------|
| base URL (OpenAI format) | `https://api.deepseek.com` |
| base URL (beta / strict tool mode) | `https://api.deepseek.com/beta` |
| base URL (Anthropic format) | `https://api.deepseek.com/anthropic` |
| default model | `deepseek-flash` → served by **DeepSeek-V4.1-Flash-1017** |
| stronger planner model | `deepseek-v4-pro` → **DeepSeek-V4-Pro-0813** |
| context length | 1,000,000 tokens |
| max output | 384,000 tokens |

`deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` are legacy names: still accepted, served by
the same V4.1-Flash model, billed at Flash price. **Vision is supported on `deepseek-flash` but not
on `deepseek-v4-pro`.**

Pricing (per 1M tokens, off-peak = half of peak; peak = 01:00–04:00 & 06:00–10:00 UTC Mon–Fri):

| | cache hit | cache miss | output |
|---|---|---|---|
| `deepseek-flash` off-peak | $0.003 | $0.15 | $0.60 |
| `deepseek-flash` peak | $0.006 | $0.30 | $1.20 |
| `deepseek-v4-pro` off-peak | $0.022 | $0.66 | $1.98 |
| `deepseek-v4-pro` peak | $0.044 | $1.32 | $3.96 |

Cost tracking in the gateway uses these exact numbers, with a peak/off-peak switch on UTC.

## Thinking mode (important)

- **Enabled by default**, default effort `high`.
- Toggle (OpenAI format, must go in `extra_body`): `{"thinking": {"type": "enabled" | "disabled"}}`.
- Effort: `reasoning_effort` = `low | high | max` (mapped: minimal/low→low, medium/high/xhigh→high,
  max/ultra→max).
- **Thinking mode ignores `temperature`, `presence_penalty`, `frequency_penalty`** (no error, no
  effect). So the builder only applies `temperature` when thinking is disabled.
- `top_p`: on `deepseek-flash` only takes effect **in thinking mode**, clamped to `0.95–1.0`; in
  non-thinking mode it is fixed at `1.0`. On `deepseek-v4-pro` it is ignored in thinking mode.
- In thinking mode the CoT is returned as `reasoning_content` at the same level as `content`.

### Tool calls + thinking (critical)

When a request carries `tools`, **`reasoning_content` must be echoed back in every subsequent
request** (even turns with no tool call) or the API returns **400**. The gateway's conversation
buffer therefore preserves `reasoning_content` for tool-carrying conversations.

## Structured output

- **JSON mode:** `response_format: {"type": "json_object"}`, and the prompt must contain the word
  "json" plus an example. If the output is not recognized as JSON the API replaces it with spaces,
  so `content` can be blank even with `finish_reason=stop` → the gateway treats blank JSON content
  as a retryable failure (and has a deterministic JSON-repair pass).
- **Tool calls:** `tools` + `tool_choice`. Every tool in `tools` is available from the start of the
  Chat Completions request (no deferred loading there).
- **Strict tool mode (beta):** base URL `https://api.deepseek.com/beta`, each function gets
  `"strict": true`, and the JSON Schema must satisfy: every object property listed in `required`,
  `additionalProperties: false`, and **no** `minLength`/`maxLength`/`minItems`/`maxItems`. Supported
  types: object, string, number, integer, boolean, array, enum, anyOf; `$ref`/`$def` allowed.
  → The gateway ships a **strict-safe projection** of the Build DSL tool schema (see
  `spec/build-dsl.v1.strict-tool-schema.json`, Milestone 3) alongside the full validation schema.

## Errors, retries, limits

| Code | Meaning | Gateway behaviour |
|------|---------|-------------------|
| 400 | bad request body | fail fast, log, surface to user |
| 401 | bad key | fail fast, alert admins |
| 402 | insufficient balance | fail fast, disable new jobs, alert admins |
| 408 | timeout | retry |
| 413 | payload too large | shrink context, retry once |
| 422 | invalid params | fail fast (usually a schema bug) |
| 429 | rate/concurrency limit | backoff + retry; honour per-`user_id` limits |
| 500 / 503 / 504 | server error / overloaded / gateway timeout | retry with backoff |

- **Concurrency:** `deepseek-flash` 2500, `deepseek-v4-pro` 500, **per account** (not per key).
- **`user_id`** (OpenAI format: `extra_body.user_id`) isolates KVCache + scheduling + content safety.
  Recommended charset ASCII letters/digits/`_`/`-`, ≤512 bytes, no PII. The gateway sets it to a
  per-(server,user) opaque id.
- **Keep-alive:** the connection stays open with empty lines (non-stream) or `: keep-alive` SSE
  comments (stream). The client must tolerate these. If inference has not started within 10 minutes
  the server closes the connection.

## Prefix caching

Static prompt prefixes are cached automatically (KV cache); cache hits are ~50× cheaper
($0.003 vs $0.15 / 1M input on Flash). The pipeline therefore sends a **stable, static system
prefix first** (persona + DSL spec + style guide), then the volatile request, and keeps tool
definitions stable so the leading prompt does not change between calls.
