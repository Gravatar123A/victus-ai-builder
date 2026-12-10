import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EvalPrompt, EvalResult } from './types.js';

/**
 * Locate the repo's `evals/` directory. Mirrors `dsl/schema.findSchemaPath`: the gateway may be run
 * from source (`src/evals`), from a build (`dist/evals`) or from an image, so we probe the usual
 * depths and allow an `EVALS_DIR` override.
 */
export function findEvalsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const override = process.env.EVALS_DIR;
  const candidates = [
    override,
    resolve(here, '..', '..', '..', 'evals'),
    resolve(here, '..', '..', '..', '..', 'evals'),
    resolve(process.cwd(), 'evals'),
    resolve(process.cwd(), '..', 'evals'),
  ].filter((c): c is string => Boolean(c));
  for (const c of candidates) {
    if (existsSync(resolve(c, 'prompts.jsonl'))) {
      return c;
    }
  }
  throw new Error(`eval set not found (tried: ${candidates.join(', ')})`);
}

/** Parse a JSONL file into objects, skipping blank lines. Throws with the offending line number. */
export function parseJsonl(text: string, source = '<inline>'): unknown[] {
  const out: unknown[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) {
      continue;
    }
    try {
      out.push(JSON.parse(line));
    } catch (err) {
      throw new Error(`${source}:${i + 1}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
    }
  }
  return out;
}

const REQUIRED_STRING = ['id', 'category', 'intent', 'difficulty', 'prompt'] as const;

/** Validate the shape of one prompt and return it narrowed, throwing a readable error otherwise. */
export function parseEvalPrompt(raw: unknown, index: number): EvalPrompt {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`prompt #${index + 1}: not an object`);
  }
  const p = raw as Record<string, unknown>;
  for (const key of REQUIRED_STRING) {
    if (typeof p[key] !== 'string' || !(p[key] as string).trim()) {
      throw new Error(`prompt #${index + 1}: missing string field '${key}'`);
    }
  }
  if (!Array.isArray(p.tags)) {
    throw new Error(`prompt '${p.id}': 'tags' must be an array`);
  }
  if (!p.expect || typeof p.expect !== 'object') {
    throw new Error(`prompt '${p.id}': 'expect' must be an object`);
  }
  return p as unknown as EvalPrompt;
}

export function loadEvalSet(dir = findEvalsDir()): EvalPrompt[] {
  const file = resolve(dir, 'prompts.jsonl');
  const prompts = parseJsonl(readFileSync(file, 'utf8'), file).map((raw, i) => parseEvalPrompt(raw, i));
  const ids = new Set<string>();
  for (const p of prompts) {
    if (ids.has(p.id)) {
      throw new Error(`duplicate eval prompt id '${p.id}'`);
    }
    ids.add(p.id);
  }
  return prompts;
}

export function loadEvalResults(file: string): EvalResult[] {
  return parseJsonl(readFileSync(file, 'utf8'), file).map((raw, i) => {
    if (!raw || typeof raw !== 'object' || typeof (raw as EvalResult).id !== 'string') {
      throw new Error(`${file}:${i + 1}: result must be an object with a string 'id'`);
    }
    return raw as EvalResult;
  });
}
