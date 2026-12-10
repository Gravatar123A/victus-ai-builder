#!/usr/bin/env node
/**
 * Eval scorecard runner.
 *
 *   node dist/evals/cli.js [--results <file>] [--set <dir>] [--min <score>] [--json] [--out <file>]
 *
 * Reads a results file (JSONL of `{id, plan}` lines) and scores it against the rubric in
 * `evals/RUBRIC.md`. With no arguments it scores the bundled example fixture, so the command always
 * produces a readable scorecard offline. Exits non-zero when the score is below `--min` (default 80)
 * or any prompt in the set is missing a result.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEvalResults, loadEvalSet, findEvalsDir } from './set.js';
import { CHECKS, summarize, verdict } from './rubric.js';
import type { EvalSummary } from './types.js';

interface Flags {
  results?: string;
  set?: string;
  min: number;
  json: boolean;
  out?: string;
  list: boolean;
  requireComplete: boolean;
}

function parse(argv: string[]): Flags {
  const flags: Flags = { min: 80, json: false, list: false, requireComplete: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const next = argv[i + 1];
    if (a === '--results' && next) {
      flags.results = next;
      i++;
    } else if (a === '--set' && next) {
      flags.set = next;
      i++;
    } else if (a === '--min' && next) {
      flags.min = Number(next);
      i++;
    } else if (a === '--out' && next) {
      flags.out = next;
      i++;
    } else if (a === '--json') {
      flags.json = true;
    } else if (a === '--list') {
      flags.list = true;
    } else if (a === '--require-complete') {
      flags.requireComplete = true;
    }
  }
  return flags;
}

function scorecardMarkdown(summary: EvalSummary, min: number, requireComplete: boolean): string {
  const v = verdict(summary, min, requireComplete);
  const lines: string[] = [];
  lines.push('# Victus AI Builder — eval scorecard');
  lines.push('');
  lines.push(`**Score ${summary.score.toFixed(1)} / 100 — ${v.toUpperCase()}** · ${summary.evaluated}/${summary.total} prompts evaluated`);
  if (summary.missing.length) {
    lines.push('');
    lines.push(`Missing results: ${summary.missing.join(', ')}`);
  }
  lines.push('', '## By category', '', '| category | n | mean score |', '|---|---|---|');
  for (const [cat, b] of Object.entries(summary.byCategory)) {
    lines.push(`| ${cat} | ${b.n} | ${b.score.toFixed(1)} |`);
  }
  lines.push('', '## By check', '', '| check | passed | of |', '|---|---|---|');
  for (const c of CHECKS) {
    const b = summary.byCheck[c.id];
    if (b) {
      lines.push(`| ${c.label} | ${b.passed} | ${b.n} |`);
    }
  }
  lines.push('', '## Per prompt', '', '| id | category | score | failed checks |', '|---|---|---|---|');
  for (const r of summary.results) {
    const failed = r.checks.filter((c) => !c.passed).map((c) => c.id);
    lines.push(`| ${r.id} | ${r.category} | ${r.score.toFixed(1)} | ${failed.join(', ') || '—'} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function main(): void {
  const flags = parse(process.argv.slice(2));
  const setDir = flags.set ?? findEvalsDir();
  const prompts = loadEvalSet(setDir);

  if (flags.list) {
    for (const p of prompts) {
      process.stdout.write(`${p.id}\t${p.category}\t${p.difficulty}\t${p.prompt}\n`);
    }
    return;
  }

  const resultsPath = flags.results ?? resolve(setDir, 'fixtures', 'results.example.jsonl');
  const results = loadEvalResults(resultsPath);
  const summary = summarize(prompts, results);

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    const markdown = scorecardMarkdown(summary, flags.min, flags.requireComplete);
    process.stdout.write(markdown);
    if (flags.out) {
      writeFileSync(flags.out, markdown, 'utf8');
      process.stdout.write(`\nwrote ${flags.out}\n`);
    }
  }

  process.exitCode = verdict(summary, flags.min, flags.requireComplete) === 'pass' ? 0 : 1;
}

main();
