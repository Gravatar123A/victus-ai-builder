package com.victus.builder.exec;

/**
 * Auto-throttle for the block placer. It watches how long the placer spends inside the tick it is
 * given and nudges the per-tick block budget up or down to hold the measured cost near a target,
 * so a 2,000,000-block job spreads itself out instead of tanking TPS.
 *
 * <p>Entirely arithmetic and Paper-free; the Paper task feeds it {@code (elapsedMillis, blocksPlaced)}
 * each tick and asks for the next {@link #recommendedBudget()}.</p>
 */
public final class TickThrottle {

    /** Tunables, mirroring the plugin config. */
    public record Settings(
            int baseBlocksPerTick,
            int minBlocksPerTick,
            int maxBlocksPerTick,
            double targetMillisPerTick,
            double emaSmoothing) {

        public static Settings defaults() {
            // 400 blocks/tick with a 25 ms target; smoothing 0.25 trades responsiveness for stability.
            return new Settings(400, 50, 4000, 25.0, 0.25);
        }
    }

    private final Settings settings;
    private double emaMillis;
    private int lastBudget;
    private int lastBlocks;
    private boolean seeded;

    public TickThrottle(Settings settings) {
        this.settings = settings == null ? Settings.defaults() : settings;
        this.lastBudget = clamp(this.settings.baseBlocksPerTick());
    }

    /** Feed one tick's measurements. {@code elapsedMillis} is time spent placing, {@code blocks} applied. */
    public void recordTick(double elapsedMillis, int blocks) {
        this.lastBlocks = blocks;
        if (!seeded) {
            emaMillis = elapsedMillis;
            seeded = true;
        } else {
            double a = Math.max(0.01, Math.min(1.0, settings.emaSmoothing()));
            emaMillis = emaMillis * (1 - a) + elapsedMillis * a;
        }
        adapt();
    }

    private void adapt() {
        if (!seeded || lastBlocks <= 0) {
            return;
        }
        double target = settings.targetMillisPerTick();
        if (target <= 0) {
            return;
        }
        double ratio = emaMillis / target;
        int next;
        if (ratio > 1.0) {
            // Over budget: scale down proportionally so we land near the target, never below the floor.
            next = (int) Math.floor(lastBudget / ratio);
        } else if (ratio < 0.75) {
            // Comfortably under budget: creep up by 15%.
            next = (int) Math.ceil(lastBudget * 1.15);
        } else {
            next = lastBudget;
        }
        lastBudget = clamp(next);
    }

    /** Blocks to attempt on the next tick. */
    public int recommendedBudget() {
        return lastBudget;
    }

    /** Smoothed milliseconds spent placing per tick. */
    public double emaMillisPerTick() {
        return emaMillis;
    }

    /** Blocks actually placed on the most recent tick. */
    public int lastBlocksPlaced() {
        return lastBlocks;
    }

    /**
     * Share of one 50 ms server tick currently consumed by the placer, as a percentage. The TPS
     * impact meter renders this; it never claims to measure whole-server load.
     */
    public double loadPercent() {
        return Math.max(0, Math.min(100, emaMillis / 50.0 * 100.0));
    }

    /** True when the throttle is currently running at its floor because the server is struggling. */
    public boolean throttled() {
        return lastBudget <= settings.minBlocksPerTick() && emaMillis > settings.targetMillisPerTick();
    }

    private int clamp(int v) {
        return Math.max(settings.minBlocksPerTick(), Math.min(settings.maxBlocksPerTick(), v));
    }
}
