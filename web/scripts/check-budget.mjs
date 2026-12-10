#!/usr/bin/env node
/**
 * Performance-budget checker.
 *
 *   npm run build && npm run build:iife && npm run budget
 *
 * Measures the gzip size of each artifact matched by `perf-budget.json` and fails (exit 1) when the
 * largest match for a rule exceeds its limit, or when a rule matches no file at all (a renamed chunk
 * should never silently stop being checked). `evaluateBudget` is exported so the logic can be unit
 * tested or reused in CI without the filesystem.
 */
import { gzipSync } from 'node:zlib';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Turn a POSIX glob (supporting `*` and `**`) into an anchored RegExp. */
export function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const pattern = escaped
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '.*');
  return new RegExp(`^${pattern}$`);
}

/**
 * @param {{name:string,glob:string,limitKb:number}[]} rules
 * @param {Record<string, number>} gzipSizes  path (posix, repo-relative to web/) → gzip bytes
 */
export function evaluateBudget(rules, gzipSizes) {
  const paths = Object.keys(gzipSizes);
  const results = rules.map((rule) => {
    const re = globToRegExp(rule.glob);
    const matched = paths.filter((p) => re.test(p));
    const files = matched.map((p) => ({ path: p, kb: gzipSizes[p] / 1024 }));
    const worstKb = files.reduce((max, f) => Math.max(max, f.kb), 0);
    const ok = matched.length > 0 && worstKb <= rule.limitKb;
    return { ...rule, files, worstKb: round1(worstKb), ok, reason: matched.length === 0 ? 'no files matched' : undefined };
  });
  return { ok: results.every((r) => r.ok), results };
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function walk(dir, base, out) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(abs, base, out);
    } else if (entry.isFile()) {
      out.push(relative(base, abs).split(sep).join('/'));
    }
  }
  return out;
}

function main() {
  const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const budget = JSON.parse(readFileSync(resolve(webDir, 'perf-budget.json'), 'utf8'));
  const gzipSizes = {};
  for (const rule of budget.artifacts) {
    for (const root of ['dist', 'dist-iife']) {
      const absRoot = resolve(webDir, root);
      try {
        if (!statSync(absRoot).isDirectory()) continue;
      } catch {
        continue;
      }
      for (const rel of walk(absRoot, webDir, [])) {
        if (globToRegExp(rule.glob).test(rel) && !(rel in gzipSizes)) {
          gzipSizes[rel] = gzipSync(readFileSync(resolve(webDir, rel))).length;
        }
      }
    }
  }

  const { ok, results } = evaluateBudget(budget.artifacts, gzipSizes);

  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify({ ok, results }, null, 2)}\n`);
  } else {
    const lines = ['Performance budget (gzip KiB)', ''];
    for (const r of results) {
      const mark = r.ok ? 'PASS' : 'FAIL';
      const detail = r.reason ? ` (${r.reason})` : ` — worst ${r.worstKb} / limit ${r.limitKb}`;
      lines.push(`[${mark}] ${r.name}: ${r.worstKb} KiB${detail}`);
      for (const f of r.files) {
        lines.push(`        ${f.kb.toFixed(1).padStart(7)} Ki  ${f.path}`);
      }
    }
    lines.push('', ok ? 'Within budget.' : 'Over budget.');
    process.stdout.write(`${lines.join('\n')}\n`);
  }

  process.exitCode = ok ? 0 : 1;
}

// Run only when invoked directly (not when imported by a test).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
