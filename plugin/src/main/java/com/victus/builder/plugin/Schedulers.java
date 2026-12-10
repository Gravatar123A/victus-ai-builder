package com.victus.builder.plugin;

import io.papermc.paper.threadedregions.scheduler.ScheduledTask;
import org.bukkit.Bukkit;
import org.bukkit.World;
import org.bukkit.plugin.Plugin;

/**
 * Folia-aware scheduling. Paper (and Folia) expose the regionised scheduler API; on regular Paper the
 * global/region schedulers simply run on the main thread, so one code path covers both.
 */
public final class Schedulers {

    private Schedulers() {
    }

    /** Run {@code task} every {@code periodTicks}, starting after {@code initialTicks}. */
    public static ScheduledTask runTimer(Plugin plugin, long initialTicks, long periodTicks, Runnable task) {
        return Bukkit.getGlobalRegionScheduler().runAtFixedRate(plugin,
                scheduled -> task.run(), Math.max(1, initialTicks), Math.max(1, periodTicks));
    }

    /** Run a one-off task on the global region thread. */
    public static void runGlobal(Plugin plugin, Runnable task) {
        Bukkit.getGlobalRegionScheduler().execute(plugin, task);
    }

    /** Run a task on the thread that owns the given chunk (Folia) / the main thread (Paper). */
    public static void runAtChunk(Plugin plugin, World world, int chunkX, int chunkZ, Runnable task) {
        Bukkit.getRegionScheduler().execute(plugin, world, chunkX, chunkZ, task);
    }

    /** Run a task off the server threads (I/O, WebSocket work). */
    public static void runAsync(Plugin plugin, Runnable task) {
        Bukkit.getAsyncScheduler().runNow(plugin, scheduled -> task.run());
    }

    public static void cancel(ScheduledTask task) {
        if (task != null) {
            task.cancel();
        }
    }
}
