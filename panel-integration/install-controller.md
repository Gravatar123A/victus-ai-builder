# One-click plugin install / update

The "Install / update plugin" button in the Builder tab reuses the panel's **proven** file pipeline
instead of inventing a new one. There are three moving parts:

| Part | File | Role |
|------|------|------|
| Manifest API | `BuilderInstallController.php` | (re)register the server in the gateway, rotate a plugin token, render `config.yml` |
| Route | `routes.api-client.php` | `POST /api/client/servers/{uuid}/ai-builder/install` |
| Container | `AiBuilderContainer.tsx` | performs the two file writes via the existing file API |

## The flow

```
Button click
   └─ POST /api/client/servers/{uuid}/ai-builder/install          (panel)
        ├─ gateway POST /api/v1/servers          (register/refresh, service JWT)
        ├─ gateway POST /api/v1/servers/{id}/tokens   (fresh plugin token)
        └─ returns { artifact:{url,directory,filename}, config:{file,contents} }
   └─ pullFile(uuid, '/plugins', artifact.url, 'VictusBuilder.jar')      → Wings downloads server-side
   └─ saveFileContents(uuid, 'plugins/VictusBuilder/config.yml', contents)
```

This mirrors `resources/scripts/components/server/extensions/pluginInstaller.ts`, which already
detects installed plugins under `/plugins` (tolerant of casing + `-Spigot`/`-Paper` suffixes) and
pulls jars via `files/pull`. Reuse `normalizePluginName()` for the "is it already installed?"
check if you want the button to say *Update* instead of *Install*.

## Why the browser does the writes, not the panel

`files/pull` and `files/write` are **client API** endpoints scoped to `{server}` — they require the
acting user's server session and the daemon (`Wings`) connection. Doing the writes server-side would
mean the panel impersonating the user against the daemon; the established pattern (plugin installer,
config marketplace) is that the browser issues those calls. Keeping to it means zero new daemon
plumbing.

`saveFileContents(uuid, file, content)` is
`POST /api/client/servers/{uuid}/files/write?file=…` with a `text/plain` body — see
`resources/scripts/api/server/files/saveFileContents.ts`.

## Why `config.yml` is minimal

`BuilderConfig` reads every key with a default (`c.getString("gateway.url", "wss://…")`), so a file
containing only `gateway.url`, `gateway.token`, `server.id` and `server.name` is valid: the plugin
fills the rest from its built-in defaults. That keeps the installer small and makes the file safe to
hand-edit later. The Settings tab edits the same keys live and persists them back (M5).

## Updating

Re-running install pulls over the existing jar (Wings overwrites) and rewrites `config.yml`. If you
rotate the token, the previous one stays valid until revoked — pass
`{ "revokeExisting": true }` to the gateway tokens route when you want a hard cutover, then call
`POST /api/v1/servers/{id}/config/reload` so the running plugin reconnects with the new token.

## Requirements

- The server must be **Minecraft / Paper**: the artifact is a Paper plugin.
- The daemon must be reachable (server need not be *running* for a pull; Wings handles the fetch).
- Set `VICTUS_BUILDER_ARTIFACT_URL` in the panel `.env` (see `config-victus.php`).

## Admin path (no per-user file permissions)

An admin (owner / `root_admin`) can also install from **Server → Files** by fetching the jar from the
release URL — the install endpoint is a convenience, not the only route.
