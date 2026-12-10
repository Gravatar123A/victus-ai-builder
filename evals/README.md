# Eval set

30 varied build/edit prompts plus a scoring rubric, used to catch regressions in the AI pipeline
(parser, planner, section builders, validator) before they reach a world. The set is deliberately
spread across surface area: materials, structures, terraform, repairs, deletions, decoration and the
full intent router vocabulary.

| File | What |
|------|------|
| `prompts.jsonl` | the 30 prompts (one JSON object per line) |
| `fixtures/results.example.jsonl` | sample model output used by `npm test` and the default scorecard |
| `RUBRIC.md` | the scoring rubric (deterministic weights + judge criteria) |

## Run it

```bash
cd gateway
npm run build
npm run eval                      # scores evals/fixtures/results.example.jsonl, prints a scorecard
npm run eval -- --json            # machine-readable summary
npm run eval -- --list            # just list the prompts
npm run eval -- --require-complete   # fail if any prompt is missing a result
```

`npm test` runs `test/evals.test.ts`, which asserts the set is well-formed (30 unique prompts, all
categories/intents present) and that the scorer flags a deliberately broken plan — entirely offline.

## Prompt format

```json
{
  "id": "build-cottage",
  "category": "build",
  "intent": "new",
  "difficulty": "easy",
  "tags": ["house", "starter", "roof"],
  "prompt": "build a small cozy oak cottage with a gable roof...",
  "expect": { "generators": ["rect_walls", "gable_roof"], "passes": ["interior"], "maxBlocks": 30000 },
  "region": null
}
```

- `category` — `build | edit | terraform | continue | repair | delete | decorate`
- `intent` — the router output this prompt should classify as (see `prompts/planner.v1.md`)
- `expect` — machine-checkable expectations (see [`RUBRIC.md`](RUBRIC.md)); any field may be omitted
- `region` — for non-`build` prompts, the box the request acts on (`{"min":{x,y,z},"max":{x,y,z}}`)

## Results format

A results file is JSONL, one line per prompt, the composed plan a run produced (or the error it hit):

```json
{"id": "build-cottage", "plan": { "dsl": "victus-build-dsl", "version": "1.0", ... }, "usage": { "ms": 1820 }}
{"id": "build-castle", "error": "planner returned invalid JSON after repair"}
```

To produce a real results file, run the pipeline with the model and append `{ id, plan }` per prompt —
this is exactly the shape `test/pipeline-mock-llm.test.ts` builds for its scripted model, so the same
harness works against a live `Agents`/`Orchestrator`. Prompts with no result are listed under
`Missing results` and fail with `--require-complete`.

## Adding prompts

Append a line to `prompts.jsonl`, keep the `id` unique, and re-run `npm test`. Keep the set balanced:
at least 12 `build` prompts, at least 6 edit-family prompts (edit/decorate/repair/delete/terraform/
continue), one of each `intent`, and a mix of `easy`/`medium`/`hard`. The test enforces uniqueness and
coverage but not the exact count beyond 30.
