package com.victus.builder.plugin.wand;

import org.bukkit.Location;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Per-player region selection set with the build wand (two corners). */
public final class SelectionStore {

    private final Map<UUID, Location> cornerA = new ConcurrentHashMap<>();
    private final Map<UUID, Location> cornerB = new ConcurrentHashMap<>();

    public void setA(UUID player, Location location) {
        cornerA.put(player, location.clone());
    }

    public void setB(UUID player, Location location) {
        cornerB.put(player, location.clone());
    }

    public Location a(UUID player) {
        return cornerA.get(player);
    }

    public Location b(UUID player) {
        return cornerB.get(player);
    }

    /** True when both corners are set in the same world. */
    public boolean isComplete(UUID player) {
        Location a = cornerA.get(player);
        Location b = cornerB.get(player);
        return a != null && b != null && a.getWorld() != null && b.getWorld() != null
                && a.getWorld().equals(b.getWorld());
    }

    public void clear(UUID player) {
        cornerA.remove(player);
        cornerB.remove(player);
    }
}
