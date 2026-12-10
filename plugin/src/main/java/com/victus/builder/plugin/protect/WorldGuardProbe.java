package com.victus.builder.plugin.protect;

import org.bukkit.Location;
import org.bukkit.World;

import java.lang.reflect.Array;
import java.lang.reflect.Method;
import java.util.logging.Logger;

/**
 * Best-effort, fully reflective WorldGuard probe. WorldEdit/WorldGuard are optional soft-deps, so
 * this class never links against them at compile time and never throws into the placer: if the
 * installed WorldGuard version does not expose the shape we expect, the probe disables itself, logs
 * once and returns {@code null} ("cannot determine"), leaving the config/border guard in charge.
 *
 * <p>It answers one question per sampled position: does the applicable region set explicitly DENY
 * building here? WorldGuard's own default for unset flags is allow, so wilderness is buildable and
 * only regions that actively deny (or that the admin listed) cause a veto.</p>
 */
public final class WorldGuardProbe {

    private final Logger logger;
    private final java.util.Set<String> denyRegionIds;
    private boolean available;
    private Throwable lastError;

    public WorldGuardProbe(Logger logger, java.util.List<String> denyRegionIds) {
        this.logger = logger;
        this.denyRegionIds = new java.util.HashSet<>();
        if (denyRegionIds != null) {
            for (String id : denyRegionIds) {
                if (id != null && !id.isBlank()) {
                    this.denyRegionIds.add(id.toLowerCase());
                }
            }
        }
        this.available = detect();
    }

    public boolean available() {
        return available;
    }

    /**
     * @return {@code TRUE} if building at this position is denied, {@code FALSE} if explicitly allowed
     *     or undetermined, or {@code null} when WorldGuard is unavailable/unsupported.
     */
    public Boolean buildDenied(World world, int x, int y, int z) {
        if (!available) {
            return null;
        }
        try {
            Object regionManager = regionManager(world);
            if (regionManager == null) {
                return null;
            }
            Object blockVector3 = blockVector3(x, y, z);
            Object applicable = invoke(regionManager, "getApplicableRegions", blockVector3);
            if (applicable == null) {
                return null;
            }
            if (anyDeniedById(applicable)) {
                return Boolean.TRUE;
            }
            return testBuildFlag(applicable) ? Boolean.TRUE : Boolean.FALSE;
        } catch (Throwable t) {
            disable("WorldGuard probe failed at " + x + "," + y + "," + z, t);
            return null;
        }
    }

    // ------------------------------------------------------------------ detection / plumbing

    private boolean detect() {
        try {
            Class.forName("com.sk89q.worldguard.WorldGuard");
            Class.forName("com.sk89q.worldedit.bukkit.BukkitAdapter");
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    private Object regionManager(World world) throws Exception {
        Object wg = Class.forName("com.sk89q.worldguard.WorldGuard")
                .getMethod("getInstance").invoke(null);
        Object platform = invoke(wg, "getPlatform");
        Object container = invoke(platform, "getRegionContainer");
        Class<?> weWorld = Class.forName("com.sk89q.worldedit.world.World");
        Object adapted = Class.forName("com.sk89q.worldedit.bukkit.BukkitAdapter")
                .getMethod("adapt", World.class).invoke(null, world);
        return container.getClass().getMethod("get", weWorld).invoke(container, adapted);
    }

    private static Object blockVector3(int x, int y, int z) throws Exception {
        Class<?> bv = Class.forName("com.sk89q.worldedit.math.BlockVector3");
        return bv.getMethod("at", int.class, int.class, int.class).invoke(null, x, y, z);
    }

    private boolean anyDeniedById(Object applicable) throws Exception {
        if (denyRegionIds.isEmpty()) {
            return false;
        }
        Object regions = invoke(applicable, "getRegions");
        if (!(regions instanceof Iterable<?> iterable)) {
            return false;
        }
        for (Object region : iterable) {
            Object id = invoke(region, "getId");
            if (id != null && denyRegionIds.contains(id.toString().toLowerCase())) {
                return true;
            }
        }
        return false;
    }

    /** Reflectively call {@code applicable.testState(null, Flags.BUILD)} and read DENY. */
    private boolean testBuildFlag(Object applicable) throws Exception {
        Object buildFlag = buildFlag();
        if (buildFlag == null) {
            return false;
        }
        Class<?> stateFlag = buildFlag.getClass();
        Object flagsArray = Array.newInstance(stateFlag, 1);
        Array.set(flagsArray, 0, buildFlag);
        Method testState = findTestState(applicable.getClass());
        if (testState == null) {
            return false;
        }
        Object result = testState.invoke(applicable, null, flagsArray);
        return result != null && "DENY".equalsIgnoreCase(result.toString());
    }

    private static Method findTestState(Class<?> type) {
        for (Method m : type.getMethods()) {
            if (m.getName().equals("testState") && m.getParameterCount() == 2
                    && m.getParameterTypes()[1].isArray()) {
                return m;
            }
        }
        return null;
    }

    private static Object buildFlag() {
        try {
            Object flags = Class.forName("com.sk89q.worldguard.protection.flags.Flags")
                    .getField("BUILD").get(null);
            return flags;
        } catch (Throwable t) {
            return null;
        }
    }

    private static Object invoke(Object target, String method, Object... args) throws Exception {
        for (Method m : target.getClass().getMethods()) {
            if (m.getName().equals(method) && m.getParameterCount() == args.length) {
                return m.invoke(target, args);
            }
        }
        throw new NoSuchMethodException(method);
    }

    private void disable(String message, Throwable t) {
        if (available) {
            logger.warning(message + " — disabling the WorldGuard probe (config protections still apply): "
                    + t.getClass().getSimpleName() + ": " + t.getMessage());
        }
        available = false;
        lastError = t;
    }

    public Throwable lastError() {
        return lastError;
    }

    /** A one-off convenience: sample the box's corners and centre and return a veto reason or null. */
    public String denyReason(World world, com.victus.builder.dsl.Bounds box) {
        if (!available || world == null || box == null) {
            return null;
        }
        int[][] samples = {
                {box.min().x(), box.min().y(), box.min().z()},
                {box.max().x(), box.min().y(), box.min().z()},
                {box.min().x(), box.min().y(), box.max().z()},
                {box.max().x(), box.max().y(), box.max().z()},
                {(box.min().x() + box.max().x()) / 2, (box.min().y() + box.max().y()) / 2,
                        (box.min().z() + box.max().z()) / 2},
        };
        for (int[] s : samples) {
            Boolean denied = buildDenied(world, s[0], s[1], s[2]);
            if (Boolean.TRUE.equals(denied)) {
                return "WorldGuard denies building at " + s[0] + "," + s[1] + "," + s[2]
                        + " in " + world.getName();
            }
        }
        return null;
    }
}
