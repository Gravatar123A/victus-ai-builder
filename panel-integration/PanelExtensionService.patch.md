# Panel patch — `PanelExtensionService` (backend feature catalogue)

`app/Services/Extensions/PanelExtensionService.php` holds the fixed catalogue of server features.
The Builder tab needs one constant and one entry. Both edits are additive.

## 1. Constant

Add alongside the other constants (near `public const AUTOMATIONS = 'automations';`):

```php
public const AI_BUILDER = 'ai-builder';
```

## 2. Definition entry

Add to the array returned by `definitions()` — e.g. right after the `AUTOMATIONS` entry. Keep the
shape identical to its neighbours (`id`, `name`, `description`, `type`, `category`, and either
`default_enabled` or `minecraft_only`):

```php
self::AI_BUILDER => [
    'id' => self::AI_BUILDER,
    'name' => 'AI Builder',
    'description' => 'Describe a build in plain language and watch it plan, preview and place itself in the world.',
    'type' => 'ai',
    'category' => 'Automation & AI',
    'minecraft_only' => true,
    'default_enabled' => false,
],
```

Notes:

- `type` values in the catalogue are loose strings (`core`, `ai`, `automation`, `minecraft`, …).
  `ai` matches the existing `DEBUGGER` entry.
- `minecraft_only: true` seeds `nest_ids` with the Minecraft nests (see `minecraftNestIds()` in
  `configuration()`), so a fresh install only offers the tab on Minecraft servers. Admins can widen
  or narrow this per nest/egg/server at `/admin/extensions`. AI Builder additionally requires the
  strict eligibility check below; overrides cannot grant it to non-Minecraft eggs.
- **`default_enabled => false` — explicit opt-in.** `PanelExtensionService::configuration()` computes
  `enabled` as `(bool) ($definition['default_enabled'] ?? true)`, so an entry with **no**
  `default_enabled` (like the installers) is actually **enabled by default**. To keep the AI Builder
  hidden until an admin turns it on, we set `default_enabled => false` explicitly. Admins enable and
  scope it per nest/egg/server at `/admin/extensions`.

## Enforce Minecraft eligibility

Copy `MinecraftBuilderEligibility.php` and add this at the start of
`configurationVisibleForServer()` (before checking configured nest/egg/server ids):

```php
if (($config['definition']['id'] ?? null) === self::AI_BUILDER
    && !\Pterodactyl\Services\Builder\MinecraftBuilderEligibility::supports($server)) {
    return false;
}
```

The session and install controllers also enforce this gate before contacting the gateway.

## Catalogue propagation

`configuration()`, `publicConfiguration()`, `isVisible()` and `visibleFor()` all iterate
`definitions()`, so the new id flows through to the admin UI and to
`ServerTransformer.visible_features` automatically. The only other backend files are the two
controllers in this directory (session + install) and their routes.

## Verification

```bash
php artisan route:list | grep extensions        # admin catalogue route present
# Toggle the feature, then confirm it appears for a server:
php artisan tinker --execute "\$s = Pterodactyl\Models\Server::first(); dump(app(Pterodactyl\Services\Extensions\PanelExtensionService::class)->visibleFor(\$s));"
```
