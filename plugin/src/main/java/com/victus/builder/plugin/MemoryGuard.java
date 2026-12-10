package com.victus.builder.plugin;

/**
 * Heap-usage check used to auto-pause a build before it can trigger an OOM. A job that would keep
 * allocating (undo entries, expansions) is paused — never failed — when usage crosses the configured
 * percentage, so an admin can free memory and the job resumes where it left off.
 */
public final class MemoryGuard {

    private MemoryGuard() {
    }

    /** Percentage of the max heap currently in use (0 when the JVM reports no maximum). */
    public static int usedPercent() {
        Runtime rt = Runtime.getRuntime();
        long max = rt.maxMemory();
        if (max <= 0) {
            return 0;
        }
        long used = rt.totalMemory() - rt.freeMemory();
        return (int) Math.min(100, used * 100L / max);
    }

    /** True when heap usage is at or above {@code percent} of the maximum. */
    public static boolean overCap(int percent) {
        int cap = Math.max(1, Math.min(100, percent));
        return usedPercent() >= cap;
    }
}
