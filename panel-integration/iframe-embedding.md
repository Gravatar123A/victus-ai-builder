# Signed-iframe embed (fallback / standalone)

The **preferred** mount is the panel tab (`AiBuilderContainer.tsx`), which loads the self-contained
IIFE bundle directly. The iframe path exists for two cases:

1. Embedding the Builder UI **outside** the panel (a future web/app surface).
2. A hard isolation boundary if a future panel React version ever conflicts with ours.

Both paths use the **same** bundle (`web/dist-iife/victus-builder-ui.iife.js`) and the **same**
gateway session JWT. Only the transport of the token differs.

## 1. Panel mints the token, iframe consumes it

The panel already knows how to mint a gateway JWT — that is `BuilderGatewayToken` +
`BuilderSessionController`. For iframe mode add a tiny view route that renders an HTML shell with the
token in a `<meta>`/JSON blob **instead of** calling the mount API directly:

```php
// routes/web.php — server-scoped, session-authenticated (NOT the client API).
Route::get('/servers/{server}/ai-builder/embed', function (Server $server, Request $request) {
    abort_unless($request->user()->id === $server->owner_id || $request->user()->root_admin, 403);

    $perms = app(Pterodactyl\Services\Servers\GetUserPermissionsService::class)
        ->handle($server, $request->user());

    return view('victus.builder-embed', [
        'gatewayUrl' => rtrim(config('victus.builder.gateway_url'), '/'),
        'token' => Pterodactyl\Services\Builder\BuilderGatewayToken::mint([
            'sub' => (string) $request->user()->id,
            'username' => $request->user()->username,
            'isRootAdmin' => (bool) $request->user()->root_admin,
            'permissions' => Pterodactyl\Http\Controllers\Api\Client\Servers\BuilderSessionController::mapPermissions(
                $perms, $request->user()->root_admin || $request->user()->id === $server->owner_id
            ),
        ], (string) config('victus.builder.jwt_secret')),
        'serverId' => $server->uuid,
        'uiUrl' => rtrim(config('victus.builder.ui_url'), '/'),
    ]);
})->middleware(['web', 'auth']);
```

`resources/views/victus/builder-embed.blade.php`:

```blade
<!doctype html>
<html data-vb-mode="dark" data-vb-accent="violet">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="{{ $uiUrl }}/style.css" data-victus-builder-style>
</head>
<body style="margin:0">
    <div id="victus-builder-root"></div>
    <script>
        window.__VICTUS_BUILDER__ = {
            gatewayUrl: @json($gatewayUrl),
            token: @json($token),
            serverId: @json($serverId),
        };
    </script>
    <script src="{{ $uiUrl }}/victus-builder-ui.iife.js" data-victus-builder-runtime></script>
</body>
</html>
```

The IIFE `mount.tsx` auto-mounts `#victus-builder-root` when no options are passed, reading
`window.__VICTUS_BUILDER__` for the token — no `postMessage` handshake needed because the token is
already in the document, same-origin.

## 2. Embedding in a parent frame (postMessage)

If the iframe is cross-origin (a marketing site or the mobile app), the token cannot be read from the
document, so the parent supplies it over `postMessage`. The bundle listens for exactly one message
shape and verifies `event.origin` against an allow-list before accepting it:

```ts
// inside the iframe document
window.addEventListener('message', (event) => {
  if (!ALLOWED_ORIGINS.includes(event.origin)) return;
  if (event.data?.type !== 'victus-builder:session') return;
  window.VictusBuilderUI?.setToken(event.data.token); // re-auths the existing WS/REST clients
});
```

The parent mints the token itself (a backend in the same trust domain as the panel), then:

```ts
iframe.contentWindow?.postMessage(
  { type: 'victus-builder:session', token, gatewayUrl, serverId },
  new URL(iframe.src).origin,
);
```

`setToken` exists on the bundle for exactly this (`window.VictusBuilderUI.setToken`). Keep tokens
short-lived (`VICTUS_BUILDER_TOKEN_TTL`, default 900s) and re-send before expiry; the WS client
reconnects with the new token.

## Security checklist

- One token, one server: the JWT's `sub`/`permissions` are set by the panel; the gateway enforces
  them on every REST call and WS subscribe.
- The iframe never receives the DeepSeek key — only the gateway does, server-side.
- Always set `iframe.sandbox` to the minimum (`allow-scripts allow-same-origin allow-forms`) and an
  explicit `allow` list; do not add `allow-top-navigation`.
- Send `Content-Security-Policy: frame-ancestors` on the embed page so only intended parents frame it.
