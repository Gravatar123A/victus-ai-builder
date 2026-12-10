# Evals

The eval set lives in [`../evals/`](../evals/): 30 varied build/edit prompts plus a scoring rubric,
used to catch regressions in the AI pipeline (parser, planner, section builders, validator) before a
plan reaches a world.

- **The set:** [`../evals/prompts.jsonl`](../evals/prompts.jsonl) — 18 `build` prompts and 12
  edit-family prompts (`edit` / `decorate` / `repair` / `delete` / `terraform` / `continue`), one per
  router intent, mixed difficulty.
- **The rubric:** [`../evals/RUBRIC.md`](../evals/RUBRIC.md) — 11 deterministic checks (weighted to
  100) plus a separate 0–5 judge pass for aesthetics.
- **The scorer:** `gateway/src/evals/` (`rubric.ts`, `set.ts`, `cli.ts`) — pure and offline.
- **The fixture:** [`../evals/fixtures/results.example.jsonl`](../evals/fixtures/results.example.jsonl)
  — sample model output so the scorecard always runs without the model.

## Run the scorecard

```bash
cd gateway
npm run build
npm run eval                      # scores evals/fixtures/results.example.jsonl → Markdown scorecard
npm run eval -- --json            # machine-readable summary
npm run eval -- --list            # list the prompts
npm run eval -- --require-complete   # fail if any prompt is missing a result
```

`gateway/test/evals.test.ts` (8 tests, part of `npm test`) asserts the set is well-formed and that the
scorer flags a deliberately broken plan — entirely offline, no key and no network.

## The CI gate

A run **passes** when the mean deterministic score is **≥ 80** and (with `--require-complete`) every
prompt has a result. Schema and semantics are hard contracts — a plan that fails either never reaches
a world — so they carry 40/100 and must be deterministic for CI to gate on them. Aesthetics stay
advisory in the judge half and out of the numeric gate. See [`../evals/RUBRIC.md`](../evals/RUBRIC.md)
for the weights and bands, and [`../evals/README.md`](../evals/README.md) for the file formats.
