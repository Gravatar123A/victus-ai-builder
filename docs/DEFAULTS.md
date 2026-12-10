# Defaults and assumptions

These are the answers I used where the kickoff questions were not fully specified, plus every
tunable default. Anything here is configurable at runtime (plugin `config.yml`, gateway env, or the
panel UI) unless marked **fixed**.

## Kickoff answers

| Question | Answer used |
|----------|-------------|
| Minecraft / Paper version | Paper **1.21.x** line, as requested (Java 21). Pinned as `paperApiVersion=1.21.11-R0.1-SNAPSHOT` in `plugin/gradle.properties`. The calendar-versioned Paper line (`26.x`) now requires **Java 25**, so it is deliberately not used while the project targets Java 21. `plugin.yml` `api-version` stays `1.21`. |
| Backend language | TypeScript + Node (Fastify) for the gateway; JSON Schema is the shared contract. |
| Panel stack | Real **Victus Panel** in `../victus-panel` (Laravel 11, React 16, Pterodactyl lineage). UI ships as a standalone React 18/Vite SPA mounted as a server-page tab (and embeddable by signed iframe). |
| Gateway hosting | Docker Compose: `gateway` + `postgres` + `redis` + `caddy`. |
| Branding | Real Victus Panel tokens; extracted in `docs/ARCHITECTURE.md` §Branding. |

## AI model defaults

| Setting | Default | Notes |
|---------|---------|-------|
| `BUILDER_MODEL` | `deepseek-flash` | Served by DeepSeek-V4.1-Flash-1017. |
| `PLANNER_MODEL` | `deepseek-v4-pro` | Stronger tier for planning / critique. |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | OpenAI-compatible. |
| `thinking` | `disabled` for bulk generation, `enabled` for planning/critique | Thinking is **on by default** upstream. |
| `reasoning_effort` | `high` for planner/critic, `low` for section builders | Only meaningful when thinking is enabled. |
| `temperature` | `0.7` (section builds), `0.2` (edit/critic) | **Ignored by the API whenever thinking is enabled.** |
| `max_tokens` | builder: `16384`; planner: `32768` | Hard API max is 384K; keep well under. |
| `response_format` | `json_object` for planner/editor/critic | Tool-calling used for builder ops where possible. |
| request timeout | connect 15s, read 300s | Upstream closes a request that has not started inference after 10 min. |
| retry | up to 4 attempts, exponential backoff 1s→16s + jitter | Retry on 408/429/500/503/504. |
| concurrency | builder 8, planner 2 (per gateway) | Account limits: 2500 (flash) / 500 (pro). |
| `user_id` | per server+user, e.g. `srv_<uuid>__u_<id>` | Enables KVCache/scheduling isolation and content-safety isolation. |

## Build limits (plugin defaults)

| Setting | Default |
|---------|---------|
| `maxBlocksPerJob` | **2,000,000** (configurable cap) |
| `maxJobVolume` (bounding box) | 512 × 384 × 512 |
| `maxHeight` | 384 (world height limits enforced too) |
| `blocksPerTick` | 400 initial |
| `tickBudgetMs` | 25 (auto-throttle target; slows when MSPT exceeds it) |
| `lightUpdates` | deferred (batched at 20/… unless `immediateLighting: true`) |
| `chunksPerTick` (load) | 4 |
| `memoryCapPercent` | 70% of heap for compiled ops |
| `concurrencyPerServer` | 1 active job (queue the rest) |
| `maxJobsQueued` | 20 |
| `autoFixIterations` | 2 |
| `undoRetention` | 25 jobs / 7 days / 2 GB, whichever hits first |

## Block safety defaults

- **Denied (always):** `minecraft:command_block*`, `minecraft:chain_command_block`,
  `minecraft:repeating_command_block`, `minecraft:structure_block`, `minecraft:structure_void`,
  `minecraft:jigsaw`, `minecraft:barrier`, `minecraft:bedrock` (as a *build material*),
  `minecraft:light` (unless admin), `minecraft:spawner`, `minecraft:tnt` (unless admin),
  `minecraft:end_portal*`, `minecraft:nether_portal`, `minecraft:budding_amethyst`.
- **Safe interactive subset allowed:** signs, banners, item frames, glow item frames, flower pots,
  and containers (chest/barrel/shulker) — contents are always left **empty**.
- **Admin-only:** `minecraft:tnt`, `minecraft:light`, `minecraft:spawner`, `minecraft:budding_amethyst`.

## Gateway / quota defaults

| Setting | Default |
|---------|---------|
| Free monthly token quota / user | 300,000 |
| Paid monthly token quota / user | 5,000,000 |
| Concurrent jobs / user | 2 |
| Concurrent jobs / server | 1 |
| Requests / minute / user | 20 |
| Hard monthly cost cap (global) | `$250` (gateway refuses new jobs past this) |
| Job cost estimate | shown **before** the job runs |

## Assumptions I had to make (flag if wrong)

1. The panel-side AI already stores provider settings in `AiSetting`; the builder reuses that auth
   and permission surface rather than inventing a second one. *(Pending the panel recon report.)*
2. The gateway is the only component that ever holds the DeepSeek key.
3. Game servers can make **outbound** connections but accept **no inbound** ports, hence the
   plugin-initiated WebSocket.
4. A single gateway instance is enough initially; Redis pub/sub keeps it horizontally scalable later.
5. `.schem` support targets the Sponge Schematic (WorldEdit) format; NBT is read/written in the plugin.
