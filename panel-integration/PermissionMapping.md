# Permission mapping (panel → builder)

The Victus Panel has no role table: access is **server owner + subuser permission strings**
(`app/Models/Permission.php`). The builder speaks a smaller vocabulary —
`view | build | edit | undo | admin` — that the gateway enforces
(`gateway/src/auth/panelAuth.ts`) and the plugin mirrors (`plugin/.../config.yml`).

The panel mints a short-lived gateway JWT (see `BuilderTokenService.php`) whose `permissions` array is
the **mapped** builder permissions, not the raw panel strings. The mapping below is the single source
of truth for that controller.

## The mapping

| Builder permission | Granted when the panel user has … | Meaning |
|--------------------|-----------------------------------|---------|
| `view`  | `file.read` (or `*`) | See jobs, history, usage, the live preview |
| `build` | `file.create` **or** `file.update` | Submit a build, cancel/approve their own jobs |
| `edit`  | `file.update` | Run targeted edits and open the diff tools |
| `undo`  | `file.update` | Undo/redo a build in the world |
| `admin` | server **owner**, or the account is `root_admin` | BYO key, tokens, quotas, kill switch, config reload |

`*` (owner wildcard) grants everything. Permission strings use the panel's wildcard matcher
(`usePermissions.ts`): `file.*` matches any `file.XYZ`.

## Where each side enforces it

- **Panel UI** gates tabs and buttons with `usePermissions()` — see `AiBuilderContainer.tsx` (`view` is
  the tab
  permission; `file.create`/`file.update` gate the in-tab install/update action).
- **Gateway** re-checks every REST call and every WS subscribe with `requireBuilderPermission(...)`
  and `assertBuilderPermission(...)`. The panel JWT is the only credential; the DeepSeek key never
  reaches the browser.
- **Plugin** re-checks its own `permissions.*` nodes (`/vbuild` commands, chest GUI) so an in-game
  player cannot exceed what the panel grants.

Defence in depth is deliberate: the panel is the identity source, but the gateway and plugin never
trust it implicitly.

## Simultaneous view of both systems

A subuser with only `file.read` can *watch* the Build tab (the tab itself needs `view`, which maps
from `file.read`) but the Submit / Cancel / Approve buttons are disabled, exactly as the plugin would
refuse the equivalent `/vbuild build` from that player. The React-16 container passes the mapped
array through `window.__VICTUS_BUILDER__.permissions`, and the SPA's `can()` helper
(`web/src/state/app.tsx`) reads it.
