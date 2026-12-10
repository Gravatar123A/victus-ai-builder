# Scoring rubric

The eval set is scored in two halves:

- **deterministic** — computed from the produced plan by `gateway/src/evals/rubric.ts`. Reproducible,
  offline, no model needed. Weighted to **100 points**.
- **judge** — a short qualitative pass (model or human) for things a validator cannot see. Reported
  separately as **0–5 stars per prompt**, not folded into the score.

`node dist/evals/cli.js` (or `npm run eval` in `gateway/`) computes the deterministic half and prints
a scorecard. A run **passes** when the mean deterministic score is **≥ 80** and no prompt is missing
(from `--require-complete`), which is the CI gate.

## Deterministic checks

| # | check | weight | passes when |
|---|-------|--------|-------------|
| 1 | `parsed` | 10 | the model returned a JSON object plan |
| 2 | `schema` | 15 | the plan validates against `spec/build-dsl.v1.schema.json` |
| 3 | `semantics` | 15 | the semantic validator passes (palette keys resolve, section deps exist and are acyclic, generators are known, no denied blocks) |
| 4 | `intent` | 10 | `plan.meta.intent` equals the intent the prompt expects |
| 5 | `sections` | 10 | the plan has at least one section or one inline op |
| 6 | `generators` | 10 | every generator listed in `expect.generators` is used |
| 7 | `kinds` | 5 | every section kind in `expect.kinds` is present |
| 8 | `passes` | 5 | every pass in `expect.passes` is enabled |
| 9 | `palette` | 10 | palette entries are well-formed and their `block` is a namespaced id |
| 10 | `footprint` | 5 | `bounds` is present and non-degenerate |
| 11 | `cost` | 5 | the plan's own block estimate is within `expect.maxBlocks` |

Each prompt may set any subset of `expect`; absent fields are not checked (and score full marks).

## Judge criteria (0–5, reported per prompt)

A judge — the planner model with a strict JSON output, or a human — rates each result on four axes
and averages them. This half exists to catch "valid but bad" plans (a cottage that is only a box).

| axis | 0 | 3 | 5 |
|------|---|---|---|
| **Intent fit** | wrong thing entirely | recognises the request | captures the request and its implied details |
| **Detail & realism** | flat box / no depth | some layering and decoration | layered palettes, depth, interiors, lighting, intentional silhouette |
| **Constraint respect** | ignores size/height/limits | roughly within limits | respects limits and says what it scoped down in `notes` |
| **Style coherence** | random blocks | one consistent style | palette and style bible agree across sections; 2-tone/gradient depth where appropriate |

Judge output shape (one line per prompt):

```json
{ "id": "build-cottage", "intentFit": 5, "detail": 4, "constraints": 5, "style": 4, "notes": "porch present, roof overhangs the walls" }
```

Anything scoring **≤ 2** on any axis is a regression worth a prompt/parser fix even if the
deterministic score is perfect.

## Why the split

Schema and semantics are hard contracts — a plan that fails them never reaches a world, so they carry
most of the weight (40/100) and must be deterministic so CI can gate on them. Aesthetics need
judgement and are noisy, so they stay advisory and out of the numeric gate.
