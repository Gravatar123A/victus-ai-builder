# Victus Panel integration

Drop-in patch set that mounts the Builder UI as a **server-page tab** in the real **Victus Panel**
(Laravel 11 + React 16, in `../victus-panel`), gates it behind the extension system and server
permissions, and adds one-click plugin install/update.

> **Status:** complete for **Milestone 4**. Nothing here is a package — each file is a patch/snippet
> or a controller that gets copied into the panel repo. Nothing in this directory runs on its own.

Recon facts these patches rely on live in [`docs/panel-notes.md`](../docs/panel-notes.md).

## What goes where in the panel repo

| File here | Copy to | Purpose |
|-----------|---------|---------|
| `routes.snippet.ts` | `resources/scripts/routers/routes.ts` | adds the **AI Builder** server tab entry |
| `AiBuilderContainer.tsx` | `resources/scripts/components/server/ai-builder/AiBuilderContainer.tsx` | React 16 container that loads + mounts the React 18 IIFE bundle |
| `extensions-id.patch.md` | `resources/scripts/lib/extensions.ts` | registers `ai-builder` as a feature id (client union) |
| `PanelExtensionService.patch.md` | `app/Services/Extensions/PanelExtensionService.php` | backend feature catalogue entry |
| `PermissionMapping.md` | (reference) | panel permission → builder permission mapping |
| `BuilderGatewayToken.php` | `app/Services/Builder/BuilderGatewayToken.php` | hand-rolled HS256 gateway JWT signer |
| `BuilderSessionController.php` | `app/Http/Controllers/Api/Client/Servers/BuilderSessionController.php` | mints the SPA session (URL + JWT + mapped perms) |
| `BuilderGatewayClient.php` | `app/Services/Builder/BuilderGatewayClient.php` | service-JWT client for the gateway admin API |
| `BuilderInstallController.php` | `app/Http/Controllers/Api/Client/Servers/BuilderInstallController.php` | install manifest (jar URL + rendered `config.yml`) |
| `routes.api-client.php` | `routes/api-client.php` | the two client routes (`/session`, `/install`) |
| `config-victus.php` | `config/victus.php` | the `builder` config block + `.env` keys |
| `install-controller.md` | (reference) | how install/update works and why |
| `iframe-embedding.md` | (reference) | signed short-lived iframe fallback + token minting |

## Apply order

1. **Backend feature** — apply `PanelExtensionService.patch.md`, add the `builder` block from
   `config-victus.php`, drop in the three PHP classes, and append the routes in
   `routes.api-client.php`.
2. **Frontend** — apply `extensions-id.patch.md`, add `AiBuilderContainer.tsx`, and append the tab
   from `routes.snippet.ts`.
3. **Serve the bundle** — build `web/dist-iife/` (`npm run build:iife`) and host it at
   `VICTUS_BUILDER_UI_URL` (`style.css` + `victus-builder-ui.iife.js`).
4. **Enable** — toggle the **AI Builder** feature per nest/egg/server at `/admin/extensions`, then
   open **Server → AI Builder**.

## Auth shape (short version)

The panel is the identity source. It mints a short-lived HS256 JWT (signed with
`PANEL_JWT_SECRET`, shared with the gateway) carrying the **mapped** builder permissions. The SPA
sends that JWT to the gateway over REST and WS. The DeepSeek key never leaves the gateway. Full
mapping: [`PermissionMapping.md`](./PermissionMapping.md).

## Honesty notes

- **Undo/redo and targeted edit execution are live (M5).** The UI dispatches
  `POST /api/v1/jobs/{jobId}/undo|redo` and `POST /api/v1/servers/{id}/scan` + `/edit` through the
  gateway, which relays them to the plugin over its outbound socket. `/vbuild undo|redo` still works
  in game.
- **No new daemon plumbing.** Install/update reuses `files/pull` + `files/write`, exactly like the
  panel's existing plugin installer.
- **PHP is unverified locally** (no PHP runtime in this environment); the controllers are written to
  the panel's real service/route signatures (`GetUserPermissionsService`, `ClientApiController`,
  `GetServerRequest`) and reviewed by hand. Run `php -l` / `php artisan route:list` after copying.
