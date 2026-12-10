# User guide

Victus AI Builder turns a sentence into a real build in your Minecraft world, and lets you tweak and
undo it without leaving the game. This guide is for **players and server staff** using it from the
Victus Panel or in game. Admins installing it should read [`INSTALL.md`](INSTALL.md).

## Where you use it

- **In game** — the `/vbuild` command and the clickable chat buttons it produces.
- **In the panel** — the **AI Builder** tab on your server's page: a prompt box, a live pipeline
  timeline, a 3D preview, job/history/library tabs, and settings.

Both talk to the same gateway, and the DeepSeek key never leaves the backend.

## Your first build

1. Open **Server → AI Builder → Build**.
2. Type a prompt and press **Build**. For example:
   > build a cozy oak cottage with a gable roof, a front porch and lanterns by the door

3. Watch the **timeline** as the pipeline runs:
   `routing → planning → sections → validating → estimating → preview`.
4. When the estimate appears, review the **blocks / tokens / estimated cost** and the 3D preview.
5. Press **Confirm** to place it (or **Discard**). Large builds may need an **admin approval** first.

In game the same flow is:

```
/vbuild build a cozy oak cottage with a gable roof and a porch
/vbuild preview            # show the ghost outline again
/vbuild confirm            # place it
/vbuild discard            # cancel
```

## The pipeline timeline

| Stage | What is happening |
|-------|-------------------|
| routing | the request is classified (new / edit / repair / …) |
| planning | a structured spec is produced (size, style, palette, sections) |
| sections | independent parts are built in parallel |
| validating | the result is checked against the DSL contract and safety rules |
| estimating | block count and a cost estimate are computed |
| preview | a ghost/3D preview is shown for confirmation |
| placing | blocks are placed, tick-budgeted, with live progress |
| verifying | the post-placement critic scans and auto-fixes small issues |

## Cost estimate and large builds

Before anything is placed you see an estimate. Big requests are **sectioned**: the gateway plans in
parts so a cathedral does not arrive as one giant list. If a request is over the per-job cap it is
**auto-scoped down** and the plan's `notes` say so — split it into two builds if you need the full
thing. Requests above the approval threshold wait for an admin.

## Edit mode

The **Edit** tab makes small, targeted changes to something already built:

1. Pick the region you want to change (Region picker).
2. The gateway asks the plugin for a **compact scan**; you see feature chips (floor, roof, windows,
   lighting, symmetry) and a voxel view.
3. Describe the change, e.g. *"recolour the roof to deepslate and add windows along the north wall"*.
4. Review the highlighted **diff** and **Confirm**.

Edits use selectors (by type, sub-box, facing, height range, outer layer, …) so only the intended
blocks change. The same safety, confirmation and undo rules apply as for a build.

## History, undo and redo

The **History** tab lists your jobs with a small diff. **Undo** reverses a build exactly (a
before-snapshot is taken first); **Redo** re-applies it. In game:

```
/vbuild undo
/vbuild redo
```

Undo history is kept per player (count, age and size limits are configurable).

## Jobs

The **Jobs** tab shows the queue and every job's state — where it is, how many blocks remain, and
buttons to **cancel**, **pause/resume**, or **approve** (admins). Admins also get **Stop all**, which
cancels the running job and clears the queue on that server.

## In-game commands

```
/vbuild help
/vbuild build <prompt>        /vbuild preview               /vbuild confirm
/vbuild discard               /vbuild cancel <job>          /vbuild jobs
/vbuild pause [job]           /vbuild resume [job]          /vbuild stop
/vbuild undo                  /vbuild redo
/vbuild wand                  /vbuild menu
/vbuild import <file.schem>   /vbuild export <name>
/vbuild reload                /vbuild killswitch <on|off>
```

The **build wand** (default `golden_hoe`) sets the two corners of a region so you can build *here* or
target an edit. **/vbuild menu** opens a chest GUI with the same actions.

## Library

The **Library** tab saves builds you want to keep and reuse: gallery, presets/styles, and
`.schem` import/export (Sponge v2/v3 read, v2 write). Exported schematics go in the plugin's
`schematics/` folder.

## Tips for good prompts

- **Say the size and the feel.** *"small"*, *"huge"*, *"medieval"*, *"cyberpunk"* steer the plan.
- **Name the style and materials.** *"stone brick with deepslate roof"* beats *"a house"*.
- **Ask for detail.** *"with interiors, lighting and a garden"* turns on the interior/lighting passes.
- **Build big in parts.** A "whole village" is better as a square, then houses, then walls.
- **Edit, don't rebuild.** To change one thing, use the Edit tab or say *"recolour the roof"* — it is
  faster and safer than replacing the whole build.

## Limits you may hit

- **Cooldown** between your jobs and a per-server concurrent-job limit.
- **Per-user / per-server monthly token budgets** and a **monthly cost cap** (an admin sets them).
- **Per-job block cap** and **bounding-box/height caps**.
- **Confirmation** is required above a configurable size; **approval** above another.
- A **global kill switch** immediately refuses new jobs (admins).

## Troubleshooting

| Message | Meaning / fix |
|---------|----------------|
| "gateway unreachable" | the panel lost the socket; retry, or tell an admin to check `/readyz` |
| "quota exceeded" | you hit a token/cost/rate limit — wait or ask an admin |
| "waiting for approval" | an admin needs to approve this build |
| "preview not confirmed" | press Confirm (or `/vbuild confirm`) |
| "build refused: protected region" | it overlaps a WorldGuard/claim/border — pick another spot |
| job stuck | `/vbuild jobs`; a job only places in loaded chunks — stand near the site |
