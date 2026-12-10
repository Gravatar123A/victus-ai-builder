package com.victus.builder.plugin;

import org.bukkit.Bukkit;

/**
 * Thin wrapper over the server's own tick metrics for the TPS-impact meter. It reports the values
 * the server exposes; it does not estimate global load itself.
 */
public final class TpsMeter {

    private TpsMeter() {
    }

    /** 1-minute TPS average, defaulting to 20 when unavailable. */
    public static double tps1m() {
        try {
            double[] tps = Bukkit.getTPS();
            return tps.length > 0 ? tps[0] : 20.0;
        } catch (Throwable t) {
            return 20.0;
        }
    }

    /** Paper's average tick time in milliseconds, or 0 when unsupported. */
    public static double averageTickMillis() {
        try {
            return Bukkit.getAverageTickTime();
        } catch (Throwable t) {
            return 0.0;
        }
    }

    /** Percentage of a 50 ms tick consumed, clamped to 0..100. */
    public static double loadPercent() {
        return Math.max(0, Math.min(100, averageTickMillis() / 50.0 * 100.0));
    }
}
