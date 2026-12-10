# Build DSL

`build-dsl.v1.schema.json` is the authoritative contract between:

- the **gateway** (LLM output, validation, compilation, cost estimate),
- the **plugin** (validation, compilation, execution),
- the **web UI** (3D preview, diff view, material list).

Everything is expressed as **data**. Model output is never executed as code or commands.

## Key rules

1. **Coordinates are relative** to `anchor` (absolute world position). `rotation` (0/90/180/270) and
   `mirror` (none/x/z) are applied at compile time, so sections generated independently still align.
2. **Block references** are never numeric ids. `blockRef.block` is either a *palette key* (a bare
   name like `wall`) or a *fully-qualified id* (contains `:`, e.g. `minecraft:oak_stairs`). Block
   state (facing/half/shape/waterlogged/…) rides in `state`.
3. **Palettes** name reusable blocks and, optionally, weighted/gradient groups. `alternatives` gives
   fallbacks when a server forbids the primary block.
4. **Sections** group ops by architectural role with `dependsOn` ordering. Every section receives the
   shared `styleBible` so independently generated pieces agree on dimensions and palette.
5. The schema is versioned by `version` (`1.0`) plus the `$id`. Breaking changes get a new file; the
   validator refuses unknown versions.

## Versioning policy

- `dsl` = `"victus-build-dsl"`, `version` = semver-ish `"MAJOR.MINOR"`.
- Additive fields bump MINOR and stay backward compatible (validator ignores unknowns in a
  documented allow-list — **not** silently: unknown fields are reported).
- Removed/renamed primitives bump MAJOR and ship a new file `build-dsl.vX.schema.json`.

## Validation pipeline

1. **Structural** — required fields, types, enums (the schema above, enforced by `ajv` in the gateway
   and by the hand-rolled validator in the plugin so it can run offline/fast).
2. **Semantic** — bounds vs world border and `maxHeight`, max blocks/volume, palette keys resolve,
   rotation/mirror applied, generator `params` checked against each generator's param spec.
3. **Safety** — block allow/deny lists, safe block states for the server version, protected regions
   (WorldGuard/claims) and denied world names.
4. **Cost** — the compiler produces an exact block count + material list so the UI can show a cost
   estimate **before** the job runs.

Errors are machine-readable (`{code, path, message, hint}`) so the gateway can feed them back to the
model for self-repair.

## Java bindings

`plugin/src/main/java/com/victus/builder/dsl/BuildOp.java` mirrors every op here as a sealed interface
with record subtypes. `Section`, `BuildPlan`, `BlockRef`, `Selector`, `RoofSpec`, etc. mirror the rest.
The mapping is 1:1 so the schema is the single source of truth.

## Strict tool projection

DeepSeek's strict tool mode forbids `minLength`/`maxLength`/`minItems`/`maxItems` and requires every
object property to be `required` with `additionalProperties: false`. The gateway therefore ships a
**strict-safe projection** of just the op shapes as the builder tool's parameter schema (Milestone 3),
generated from this file, while the full file remains the validation authority.
