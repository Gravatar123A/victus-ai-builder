/**
 * JSON extraction/repair helpers. The model is instructed to emit bare JSON, but DeepSeek's JSON mode
 * can still wrap output in fences or add prose, and thinking-model output can include a stray
 * sentence. These utilities recover the JSON object without ever executing model output.
 */

/** Remove a leading/trailing ```json … ``` fence if present. */
export function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fence = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n```$/m.exec(trimmed);
  if (fence) {
    return fence[1]!.trim();
  }
  return trimmed;
}

/**
 * Extract the first balanced JSON object/array from arbitrary text. Respects string literals and
 * escapes so braces inside strings do not confuse the scanner. Returns null when none is found.
 */
export function extractFirstJsonValue(text: string): string | null {
  const start = firstIndexOfAny(text, ['{', '[']);
  if (start < 0) {
    return null;
  }
  const open = text[start]!;
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === open) {
      depth++;
    } else if (ch === close) {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

/** Attempt a tolerant parse: bare, fenced, or embedded JSON. Returns null when nothing parses. */
export function tryParseJson<T = unknown>(text: string): T | null {
  const candidates = [text.trim(), stripCodeFence(text)];
  const extracted = extractFirstJsonValue(text);
  if (extracted) {
    candidates.push(extracted);
  }
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function firstIndexOfAny(text: string, chars: string[]): number {
  let best = -1;
  for (const c of chars) {
    const idx = text.indexOf(c);
    if (idx >= 0 && (best < 0 || idx < best)) {
      best = idx;
    }
  }
  return best;
}
