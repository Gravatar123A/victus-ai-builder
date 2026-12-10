<?php

namespace Pterodactyl\Services\Builder;

use Pterodactyl\Models\Server;

class MinecraftBuilderEligibility
{
    /** Classify the assigned egg, never customer-editable startup commands or Java images. */
    public static function supports(Server $server): bool
    {
        $server->loadMissing(['egg', 'nest']);
        if (!$server->egg) {
            return false;
        }

        $names = ($server->nest?->name ?? '') . ' ' . $server->egg->name;

        return preg_match('/\b(minecraft|paper|purpur|spigot|bukkit|folia|forge|neoforge|fabric|quilt)\b/i', $names) === 1;
    }
}
