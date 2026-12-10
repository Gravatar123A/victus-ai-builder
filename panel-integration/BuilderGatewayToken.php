<?php

/*
 * PANEL DROP-IN — app/Services/Builder/BuilderGatewayToken.php
 *
 * Mints the short-lived HS256 gateway JWT. This is a *hand-rolled* signer on purpose: the panel
 * ships no JWT package (composer.json has no firebase/php-jwt), and the gateway verifies exactly
 * this header/payload shape (see gateway/src/auth/panelJwt.ts). Adding a dependency just for this
 * one token is not worth it — hash_hmac is in the standard library.
 *
 * SECURITY: the signing secret is `PANEL_JWT_SECRET`, shared with the gateway. It must never reach
 * the browser except as a signed token, and it is NOT the DeepSeek key.
 */

namespace Pterodactyl\Services\Builder;

class BuilderGatewayToken
{
    /**
     * @param array<string, mixed> $claims sub, username, isRootAdmin, permissions, …
     */
    public static function mint(array $claims, string $secret, int $ttlSeconds = 900): string
    {
        $now = time();

        $payload = array_merge([
            'iat' => $now,
            'exp' => $now + $ttlSeconds,
            'iss' => 'victus-panel',
        ], $claims);

        $header = self::b64url(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $body = self::b64url(json_encode($payload, JSON_UNESCAPED_SLASHES));
        $signingInput = $header . '.' . $body;
        $signature = self::b64url(hash_hmac('sha256', $signingInput, $secret, true));

        return $signingInput . '.' . $signature;
    }

    private static function b64url(string $binary): string
    {
        return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
    }
}
