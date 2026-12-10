<?php

/*
 * PANEL PATCH — routes/api-client.php
 *
 * Add the two AI Builder client routes INSIDE the existing `servers/{server}` group
 * (see routes/api-client.php, the group that already applies ServerSubject +
 * AuthenticateServerAccess + ResourceBelongsToServer). Append this block next to the
 * `/app-control` or `/files` groups. No new middleware is required: membership of that
 * group is exactly the access check we want, and `GetServerRequest` is the same form
 * request the ServerController already uses.
 *
 * Controllers live in app/Http/Controllers/Api/Client/Servers/ (see the drop-ins in this dir).
 */

use Pterodactyl\Http\Controllers\Api\Client\Servers\BuilderSessionController;
use Pterodactyl\Http\Controllers\Api\Client\Servers\BuilderInstallController;

// ── inside Route::group(['prefix' => '/servers/{server}', ...], function () { ... }) ──

Route::group(['prefix' => '/ai-builder'], function () {
    // Mint the gateway session (URL + short-lived JWT + mapped permissions) for the SPA.
    Route::get('/session', BuilderSessionController::class)->name('api:client:server.ai-builder.session');

    // Return the install manifest (jar URL + rendered config.yml) consumed by the tab container.
    Route::post('/install', BuilderInstallController::class)->name('api:client:server.ai-builder.install');
});
