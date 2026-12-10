<?php

/*
 * PANEL DROP-IN — app/Services/Builder/BuilderGatewayClient.php
 *
 * A tiny server-side client for the gateway's *admin* REST surface. It authenticates with a
 * short-lived service JWT (a panel admin identity) and is used only by the install controller.
 *
 * Routes used (see spec/openapi.yaml):
 *   POST /api/v1/servers               register/refresh a server   -> { server, token }
 *   POST /api/v1/servers/{id}/tokens   rotate the plugin token     -> { token }
 *
 * Never used from the browser, and it never sees the DeepSeek key.
 */

namespace Pterodactyl\Services\Builder;

use Illuminate\Support\Facades\Http;

class BuilderGatewayClient
{
    public function __construct(
        private string $baseUrl,
        private string $jwtSecret,
    ) {
        $this->baseUrl = rtrim($baseUrl, '/');
    }

    public static function fromConfig(): self
    {
        return new self(
            (string) config('victus.builder.gateway_url'),
            (string) config('victus.builder.jwt_secret'),
        );
    }

    public function upsertServer(string $serverId, string $name, string $ownerUserId): void
    {
        $this->post('/api/v1/servers', [
            'id' => $serverId,
            'name' => $name,
            'ownerUserId' => $ownerUserId,
        ]);
    }

    public function rotateToken(string $serverId, string $label): string
    {
        $data = $this->post("/api/v1/servers/{$serverId}/tokens", [
            'label' => $label,
            'revokeExisting' => false,
        ]);

        return (string) ($data['token'] ?? '');
    }

    /**
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function post(string $path, array $body): array
    {
        $token = BuilderGatewayToken::mint([
            'sub' => 'panel-service',
            'username' => 'victus-panel',
            'isRootAdmin' => true,
            'permissions' => ['admin'],
        ], $this->jwtSecret, 120);

        $response = Http::withToken($token)
            ->acceptJson()
            ->timeout(15)
            ->post($this->baseUrl . $path, $body);

        $response->throw();

        $json = $response->json();

        return is_array($json) ? $json : [];
    }
}
