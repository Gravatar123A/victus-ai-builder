#!/usr/bin/env node
/**
 * Regenerate `prompts.lock.json`: a content hash of every prompt file plus the hash of each file's
 * **static prefix** (the byte-stable system message DeepSeek prefix-caches). A change to a static
 * prefix invalidates the server-side cache and must be an intentional, reviewed prompt-version bump.
 *
 * Usage: node scripts/prompt-lock.mjs   (run from the `gateway/` directory)
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const promptsDir = resolve(here, '..', '..', 'prompts');
const outFile = resolve(here, '..', 'prompts.lock.json');

const SPLIT_MARKER = /\n---\s*[A-Z][A-Z0-9 _-]*\s*---\s*\n/;

/** Mirrors `PromptLibrary.split` in src/ai/prompts.ts. */
function staticPrefix(text) {
  const idx = text.search(SPLIT_MARKER);
  if (idx < 0) {
    return text.trim();
  }
  const match = text.match(SPLIT_MARKER);
  const splitAt = idx + match[0].length;
  return text.slice(0, splitAt).trim();
}

const files = readdirSync(promptsDir).filter((f) => f.endsWith('.md')).sort();
const prompts = {};
const globalHash = createHash('sha256');

for (const file of files) {
  const text = readFileSync(join(promptsDir, file), 'utf8');
  const contentHash = createHash('sha256').update(text, 'utf8').digest('hex');
  const prefixHash = createHash('sha256').update(staticPrefix(text), 'utf8').digest('hex');
  prompts[file] = { contentHash, staticPrefixHash: prefixHash, bytes: Buffer.byteLength(text, 'utf8') };
  globalHash.update(`${file}\n`).update(text, 'utf8');
}

const lock = {
  generatedBy: 'scripts/prompt-lock.mjs',
  algorithm: 'sha256',
  promptDir: 'prompts/',
  count: files.length,
  combinedHash: globalHash.digest('hex'),
  prompts,
};

writeFileSync(outFile, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
process.stdout.write(`wrote ${outFile} (${files.length} prompts, combined ${lock.combinedHash.slice(0, 12)})\n`);
