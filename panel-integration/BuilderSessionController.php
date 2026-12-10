<?php

/*
 * PANEL DROP-IN — app/Http/Controllers/Api/Client/Servers/BuilderSessionController.php
 *
 * Mints everything the SPA container needs to start: the gateway URL, a short-lived gateway JWT
 * carrying the *mapped* builder permissions, and the location of the self-contained UI bundle.
 *
 * It is mounted under the panel's client API, so it is automatically behind
 * `AuthenticateServerAccess` + `ResourceBelongsToServer` (see routes.ai-builder.php). The DeepSeek
 * key is never involved here.
 *
 * Permission mapping lives in panel-integration/PermissionMapping.md — keep the two in sync.
 */

namespace Pterodactyl\Http\Controllers\Api\Client\Servers;

use Pterodactyl\Models\Server;
use Pterodactyl\Services\Builder\BuilderGatewayToken;
use Pterodactyl\Services\Servers\GetUserPermissionsService;
use Pterodactyl\Http\Controllers\Api\Client\ClientApiController;
use Pterodactyl\Http\Requests\Api\Client\Servers\GetServerRequest;

class BuilderSessionController extends ClientApiController
{
    public function __construct(private GetUserPermissionsService $permissions)
    {
        parent::__construct();
    }

    public function __invoke(GetServerRequest $request, Server $server): array
    {
        $user = $request->user();
        $panelPermissions = $this->permissions->handle($server, $user);
        $isOwnerOrRoot = $user->root_admin || $user->id === $server->owner_id;

        $builderPermissions = self::mapPermissions($panelPermissions, (bool) $isOwnerOrRoot);

        $token = BuilderGatewayToken::mint([
            'sub' => (string) $user->id,
            'username' => $user->username,
            'isRootAdmin' => (bool) $user->root_admin,
            'permissions' => $builderPermissions,
        ], (string) config('victus.builder.jwt_secret'), (int) config('victus.builder.token_ttl', 900));

        return [
            'gatewayUrl' => rtrim((string) config('victus.builder.gateway_url'), '/'),
            'token' => $token,
            // The gateway keys servers by the panel UUID (see the install controller).
            'serverId' => $server->uuid,
            'permissions' => $builderPermissions,
            'username' => $user->username,
            'userId' => (string) $user->id,
            'isRootAdmin' => (bool) $user->root_admin,
            'uiBaseUrl' => rtrim((string) config('victus.builder.ui_url'), '/'),
        ];
    }

    /**
     * Panel permission strings → the builder's `view|build|edit|undo|admin`.
     *
     * @param string[] $panel
     * @return string[]
     */
    public static function mapPermissions(array $panel, bool $isOwnerOrRoot): array
    {
        $has = static function (string $permission) use ($panel): bool {
            foreach ($panel as $granted) {
                if ($granted === '*' || $granted === $permission) {
                    return true;
                }
                // Wildcards use the panel's `file.*` form.
                if (str_ends_with($granted, '.*') && str_starts_with($permission, substr($granted, 0, -1))) {
                    return true;
                }
            }

            return false;
        };

        $out = [];
        if ($has('file.read')) {
            $out[] = 'view';
        }
        if ($has('file.create') || $has('file.update')) {
            $out[] = 'build';
        }
        if ($has('file.update')) {
            $out[] = 'edit';
            $out[] = 'undo';
        }
        if ($isOwnerOrRoot) {
            $out[] = 'admin';
        }

        return array_values(array_unique($out));
    }
}
