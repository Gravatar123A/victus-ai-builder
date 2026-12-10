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

`plan.apply` carries a complete, **validated** Build DSL plan (`spec/build-dsl.v1.schema.json`). The
plugin parses it with the same Gson bindings the gateway uses, re-validates it, compiles it, expands
it against the live world, and either queues it or opens the ghost/confirm handshake (when the job
exceeds `ai.confirmAboveBlocks` and `safety.requireConfirmation`).

If `plan.apply` reuses an `id` that already has a journal on disk, the cursor resumes from the last
checkpoint instead of restarting.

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
