# Plugin ↔ Gateway protocol (v1)

The plugin opens **one outbound WebSocket** to the gateway (`gateway.url`), presenting a rotatable
per-server bearer token in the `Authorization` header. The gateway never dials the game server.
Messages are JSON objects with a `type` string and a `v` (protocol version) field added by the
client on send.

> This is the contract the plugin (Milestone 2) and the gateway (Milestone 3) share. It is versioned
> and additive: unknown `type`s are ignored and logged at FINE, and unknown keys are preserved.

## Handshake

| Direction | Type | Payload |
|-----------|------|---------|
| plugin → gateway | `hello` | `serverId`, `name`, `plugin` (version) |
| plugin → gateway | `heartbeat` | *(none)* — every `gateway.heartbeatSeconds` |

The gateway drops a socket silent for 3× the heartbeat interval. The plugin reconnects with capped
exponential backoff (`gateway.reconnectSeconds` → `gateway.maxBackoffSeconds`).

## Jobs

| Direction | Type | Payload |
|-----------|------|---------|
| panel/player → gateway | *(gateway-internal)* | natural-language build request |
| plugin → gateway | `job.request` | `prompt`, `player` (uuid), `name`, `world` — sent by `/vbuild build` |
| gateway → plugin | `plan.apply` | `id` (job id), `prompt`, `player` (uuid), `name`, `plan` (Build DSL object) |
| plugin → gateway | `job.accepted` | `id`, `blocks` |
| gateway → plugin | `job.cancel` | `id` |
| plugin → gateway | `job.result` | `id`, `status` (`done`\|`failed`\|`cancelled`), `blocks`, and on success a `scan` (the compact post-build region scan the critic consumes, when `ai.autoFixIterations > 0` and the region is small enough) |

`plan.apply` carries a complete, **validated** Build DSL plan (`spec/build-dsl.v1.schema.json`). The
plugin parses it with the same Gson bindings the gateway uses, re-validates it, compiles it, expands
it against the live world, and either queues it or opens the ghost/confirm handshake (when the job
exceeds `ai.confirmAboveBlocks` and `safety.requireConfirmation`).

If `plan.apply` reuses an `id` that already has a journal on disk, the cursor resumes from the last
checkpoint instead of restarting.

## Edit mode + region scans (Milestone 5)

The gateway never reads the world itself. To edit an existing structure it asks the plugin for a
**compact region scan** (palette-indexed, run-length-encoded layer slices, detected semantic features,
and unsupported-block positions), reasons about it, and dispatches back a small set of **diff ops**.

| Direction | Type | Payload |
|-----------|------|---------|
| gateway → plugin | `region.request` | `id` (request id), `world`, `region` (absolute `{min,max}`), `palette` (optional seed so the scan reuses the build's own keys) |
| plugin → gateway | `region.result` | `id`, `ok`, `scan` (the `RegionScan`), or `ok:false` + `error` |
| gateway → plugin | `edit.apply` | `id` (job id), `prompt`, `player`, `name`, `world`, `anchor` (absolute world min of the scan), `bounds` (scan-relative `{min,max}`), `palette`, `ops` (Build DSL op array using scan-relative coordinates) |

`edit.apply` is wrapped by the plugin into a minimal Build DSL plan (`anchor` = the scanned region's
absolute minimum, `bounds` = the scan-relative box) and goes through the **same** validation,
protection, confirmation and undo paths as `plan.apply`.

`RegionScan` shape (all coordinates relative to `origin`, except `origin` itself):

```json
{
  "origin": {"x": 100, "y": 64, "z": 200},
  "size": {"x": 16, "y": 8, "z": 16},
  "palette": [{"key": "_air", "block": "minecraft:air"}, {"key": "wall", "block": "minecraft:stone"}],
  "layers": [{"y": 0, "rle": "256:1"}, {"y": 1, "rle": "16:1,224:0,16:1"}],
  "features": [{"kind": "wall", "id": "wall_north", "face": "north", "bounds": {"min": {"x": 0, "y": 0, "z": 0}, "max": {"x": 15, "y": 6, "z": 0}}}],
  "overhangs": [{"x": 3, "y": 4, "z": 7}],
  "stats": {"solidBlocks": 512, "dominantKey": "wall", "height": 8, "floorY": 0, "unloadedColumns": 0}
}
```

## History (undo / redo)

Undo/redo is applied by the plugin (per-owner history lives there); the gateway only asks for it.

| Direction | Type | Payload |
|-----------|------|---------|
| gateway → plugin | `history.undo` | `id` (request id), `jobId`, `player` (panel account id or Minecraft UUID), `world` |
| gateway → plugin | `history.redo` | `id` (request id), `jobId`, `player` (panel account id or Minecraft UUID), `world` |
| plugin → gateway | `history.result` | `id`, `action` (`undo`\|`redo`), `ok`, `blocks`, and `error` when `ok` is false |

The REST request waits for the matching server's acknowledgement. A refused or timed-out action is
an error, not a successful dispatch. Panel account ids map to stable namespaced UUIDs in the plugin,
so each account has its own history without needing an online Minecraft player. Requests identify
the exact job; out-of-order undo/redo is refused rather than changing a different job. History stacks
remain in memory and are unavailable after plugin restart.

## Control

| Direction | Type | Payload |
|-----------|------|---------|
| gateway → plugin | `stop_all` | *(none)* — cancel the queue and the running job (global "stop all jobs") |
| gateway → plugin | `config.reload` | *(none)* — reload `config.yml` and re-derive services |
| gateway → plugin | `ping` | *(none)* |
| plugin → gateway | `pong` | *(none)* |

## Not yet defined here

Streaming stage timeline events, live 3D voxel preview frames, usage/cost reporting and the panel
REST/OpenAPI surface are **Milestone 3–4** deliverables. They will extend this envelope; the plugin's
dispatcher already ignores unknown types so older plugins keep working.
