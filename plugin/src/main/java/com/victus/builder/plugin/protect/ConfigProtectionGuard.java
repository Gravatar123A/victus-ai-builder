package com.victus.builder.plugin.protect;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.plugin.BuilderConfig;
import com.victus.builder.validator.RegionBoxes;
import org.bukkit.World;
import org.bukkit.WorldBorder;

import java.util.List;

/**
 * Built-in protection with no external plugins: admin-configured {@code protections.denyRegions}
 * boxes plus the live world border. Always available, so {@code safety.respectProtections} has an
 * effect even on a bare server.
 */
public final class ConfigProtectionGuard implements ProtectionGuard {

    private final List<RegionBoxes.Box> denyRegions;
    private final boolean respectWorldBorder;

    public ConfigProtectionGuard(BuilderConfig config) {
        this.denyRegions = RegionBoxes.parseAll(config.protections().denyRegions());
        this.respectWorldBorder = config.protections().respectWorldBorder();
    }

    @Override
    public String denyReason(World world, Bounds box) {
        if (world == null || box == null) {
            return null;
        }
        if (RegionBoxes.anyIntersects(denyRegions, world.getName(), box)) {
            return "the build overlaps a protected region in " + world.getName();
        }
        if (respectWorldBorder && !insideBorder(world.getWorldBorder(), box)) {
            return "the build extends outside the world border of " + world.getName();
        }
        return null;
    }

    private static boolean insideBorder(WorldBorder border, Bounds box) {
        if (border == null) {
            return true;
        }
        double minX = box.min().x();
        double minZ = box.min().z();
        double maxX = box.max().x() + 1.0; // max corner is inclusive
        double maxZ = box.max().z() + 1.0;
        return border.isInside(new org.bukkit.Location(null, minX, 0, minZ))
                && border.isInside(new org.bukkit.Location(null, maxX, 0, maxZ));
    }
}
