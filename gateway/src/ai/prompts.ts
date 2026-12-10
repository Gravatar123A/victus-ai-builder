import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

/**
 * Loads the versioned prompt files from `/prompts` and splits each into the **static prefix** (the
 * byte-stable system message that DeepSeek prefix-caches) and the **request template** (rendered with
 * volatile data and sent as the user message).
 *
 * Files use a `--- NAME ---` marker (e.g. `--- REQUEST ---`, `--- SECTION ---`, `--- SCAN ---`) to
 * separate the static prefix from the request template, and `{{VAR}}` placeholders in the tail.
 */
export interface RenderedPrompt {
  file: string;
  version: string;
  /** Byte-stable system message — must be identical across calls for prefix caching. */
  system: string;
  /** Rendered, volatile user message. */
  user: string;
}

// Each prompt file separates its byte-stable static prefix from the volatile request template with a
// `--- NAME ---` marker line (REQUEST, SECTION, SCAN, CONTEXT, BROKEN, ...).
const SPLIT_MARKER = /\n---\s*[A-Z][A-Z0-9 _-]*\s*---\s*\n/;

export class PromptLibrary {
  private readonly cache = new Map<string, string>();

  constructor(private readonly dir: string) {
    if (!existsSync(dir)) {
      throw new Error(`prompts directory not found: ${dir}`);
    }
  }

  static defaultDir(): string {
    const here = dirname(fileURLToPath(import.meta.url));
    const override = process.env.PROMPTS_DIR;
    const candidates = [
      override,
      resolve(here, '..', '..', '..', 'prompts'), // dist/ai -> repo/prompts
      resolve(here, '..', '..', '..', '..', 'prompts'),
      resolve(process.cwd(), 'prompts'),
      resolve(process.cwd(), '..', 'prompts'),
    ].filter((c): c is string => Boolean(c));
    for (const c of candidates) {
      if (existsSync(c)) {
        return c;
      }
    }
    throw new Error(`could not locate the prompts directory (tried: ${candidates.join(', ')})`);
  }

  raw(name: string, version = 'v1'): string {
    const key = `${name}.${version}`;
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }
    const path = join(this.dir, `${name}.${version}.md`);
    if (!existsSync(path)) {
      throw new Error(`prompt file not found: ${path}`);
    }
    const text = readFileSync(path, 'utf8');
    this.cache.set(key, text);
    return text;
  }

  /** Split a prompt into its static prefix and request template. */
  split(name: string, version = 'v1'): { static: string; request: string } {
    const text = this.raw(name, version);
    const idx = text.search(SPLIT_MARKER);
    if (idx < 0) {
      // No marker: treat the whole file as the static prefix (some prompts are system-only).
      return { static: text.trim(), request: '' };
    }
    const match = text.match(SPLIT_MARKER)!;
    const splitAt = idx + match[0].length;
    return { static: text.slice(0, splitAt).trim(), request: text.slice(splitAt).trim() };
  }

  render(name: string, version: string, vars: Record<string, string>): RenderedPrompt {
    const { static: prefix, request } = this.split(name, version);
    return {
      file: `${name}.${version}.md`,
      version,
      system: prefix,
      user: fillTemplate(request, vars),
    };
  }
}

/** A content hash of the static prefixes, for the prompt lock file / cache-busting audit. */
export function hashStaticPrefixes(
  lib: PromptLibrary,
  entries: { name: string; version: string }[],
): string {
  const hash = createHash('sha256');
  for (const e of entries) {
    hash.update(`${e.name}.${e.version}\n`).update(lib.split(e.name, e.version).static);
  }
  return hash.digest('hex');
}

/** Replace `{{VAR}}` placeholders; unknown placeholders collapse to empty strings (never left literal). */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const value = vars[key];
    return value ?? '';
  });
}

/** Fence untrusted text so the model treats it as data, matching the prompt-injection hardening. */
export function fenceUntrusted(text: string): string {
  return `<<<USER_REQUEST>>>\n${sanitizeUntrusted(text)}\n<<<END_USER_REQUEST>>>`;
}

/** Strip the fence sentinels from untrusted text (for templates that already add the fences). */
export function sanitizeUntrusted(text: string): string {
  return text.replace(/<<</g, '‹‹‹').replace(/>>>/g, '›››');
}
