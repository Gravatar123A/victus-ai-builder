package com.victus.builder.plugin.protect;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.plugin.BuilderConfig;
import org.bukkit.World;
import org.bukkit.plugin.Plugin;

/**
 * Builds the effective {@link ProtectionGuard}: the always-on config/border guard, optionally
 * composed with the reflective {@link WorldGuardProbe}. WorldGuard, when present and supported,
 * gets the final say (it knows about claims the plugin cannot see).
 */
public final class Protection {

    private Protection() {
    }

    public static ProtectionGuard build(Plugin plugin, BuilderConfig config) {
        if (!config.safety().respectProtections()) {
            return ProtectionGuard.allowing();
        }
        ConfigProtectionGuard base = new ConfigProtectionGuard(config);
        WorldGuardProbe probe = new WorldGuardProbe(plugin.getLogger(),
                config.protections().denyWorldGuardRegions());
        if (!probe.available()) {
            plugin.getLogger().info("WorldGuard not detected; using config/border protections only.");
            return base;
        }
        plugin.getLogger().info("WorldGuard detected; region protections are enforced.");
        return (World world, Bounds box) -> {
            String baseReason = base.denyReason(world, box);
            if (baseReason != null) {
                return baseReason;
            }
            return probe.denyReason(world, box);
        };
    }
}
