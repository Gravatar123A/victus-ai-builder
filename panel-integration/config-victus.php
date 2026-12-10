<?php

/*
 * PANEL DROP-IN — config/victus.php (append a `builder` block)
 *
 * Add this block to the array returned by config/victus.php, alongside `nextcloud` /
 * `drive_backups`. Then add the matching keys to .env (see below).
 *
 * NOTE: `jwt_secret` is the SAME value as the gateway's PANEL_JWT_SECRET. Treat it like the
 * application key — never commit it, never print it, never send it to the browser.
 */

return [
    // … existing nextcloud / drive_backups blocks …

    'builder' => [
        // Gateway REST/WS base URL as seen from the panel backend (server-to-server).
        'gateway_url' => env('VICTUS_BUILDER_GATEWAY_URL', 'https://ai-builder.victus.example'),

        // WebSocket URL written into the plugin config.yml. wss:// in production.
        'gateway_ws_url' => env('VICTUS_BUILDER_GATEWAY_WS_URL', 'wss://ai-builder.victus.example/ws/server'),

        // Where the self-contained SPA bundle + stylesheet are served from (the built
        // web/dist-iife/ output, served by Caddy/nginx — see deploy/).
        'ui_url' => env('VICTUS_BUILDER_UI_URL', 'https://ai-builder.victus.example/ui'),

        // Where Wings pulls the built plugin jar from (the release artifact).
        'artifact_url' => env('VICTUS_BUILDER_ARTIFACT_URL'),

        // Shared HS256 secret — must equal the gateway's PANEL_JWT_SECRET.
        'jwt_secret' => env('VICTUS_BUILDER_JWT_SECRET'),

        // Gateway session lifetime, in seconds. Keep short.
        'token_ttl' => (int) env('VICTUS_BUILDER_TOKEN_TTL', 900),
    ],
];

/*
 * .env additions (panel):
 *
 *   VICTUS_BUILDER_GATEWAY_URL=https://ai-builder.victus.example
 *   VICTUS_BUILDER_GATEWAY_WS_URL=wss://ai-builder.victus.example/ws/server
 *   VICTUS_BUILDER_UI_URL=https://ai-builder.victus.example/ui
 *   VICTUS_BUILDER_ARTIFACT_URL=https://github.com/<org>/victus-ai-builder/releases/latest/download/VictusBuilder.jar
 *   VICTUS_BUILDER_JWT_SECRET=<same random string as the gateway PANEL_JWT_SECRET>
 *   VICTUS_BUILDER_TOKEN_TTL=900
 */
