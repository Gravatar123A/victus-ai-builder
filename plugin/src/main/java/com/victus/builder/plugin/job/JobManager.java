package com.victus.builder.plugin.job;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.exec.Pos;
import com.victus.builder.plugin.BlockWriter;
import com.victus.builder.plugin.BuilderConfig;
import com.victus.builder.plugin.MemoryGuard;
import com.victus.builder.plugin.Text;
import com.victus.builder.plugin.history.UndoService;
import org.bukkit.Bukkit;
import org.bukkit.boss.BarColor;
import org.bukkit.boss.BarStyle;
import org.bukkit.boss.BossBar;
import org.bukkit.entity.Player;
import org.bukkit.plugin.Plugin;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;

/**
 * Serialises and executes build jobs, one at a time, on the server's region thread. Each tick it
 * drains a throttle-sized batch of blocks, records undo, updates the boss bar and checkpoints the
 * resumable journal. Cancelling and the global stop-all hook are handled here.
 */
public final class JobManager {

    private static final int CHECKPOINT_EVERY_TICKS = 40;

    private final Plugin plugin;
    private volatile BuilderConfig config;
    private final UndoService undoService;

    private final Deque<BuildJob> queue = new ArrayDeque<>();
    private BuildJob active;
    private BossBar bar;
    private int ticksSinceCheckpoint;
    private volatile java.util.function.Consumer<BuildJob> completionHook;

    public JobManager(Plugin plugin, BuilderConfig config, UndoService undoService) {
        this.plugin = plugin;
        this.config = config;
        this.undoService = undoService;
    }

    /**
     * Register a callback invoked (on the server thread) whenever a job ends — completed, cancelled
     * or stopped. The plugin uses it to report {@code job.result} back to the gateway.
     */
    public void setCompletionHook(java.util.function.Consumer<BuildJob> hook) {
        this.completionHook = hook;
    }

    private void onJobEnded(BuildJob job) {
        java.util.function.Consumer<BuildJob> hook = completionHook;
        if (hook == null) {
            return;
        }
        try {
            hook.accept(job);
        } catch (RuntimeException e) {
            plugin.getLogger().warning("job completion hook failed for " + job.id() + ": " + e.getMessage());
        }
    }

    public void setConfig(BuilderConfig config) {
        this.config = config;
    }

    public synchronized boolean submit(BuildJob job) {
        if (config.safety().killSwitch()) {
            job.state(BuildJob.State.FAILED);
            notifyOwner(job, Text.error("The builder kill switch is on; job refused."));
            return false;
        }
        if (queue.size() >= config.limits().maxJobsQueued()) {
            job.state(BuildJob.State.FAILED);
            notifyOwner(job, Text.error("Too many queued jobs; try again shortly."));
            return false;
        }
        queue.addLast(job);
        startNextIfIdle();
        return true;
    }

    private void startNextIfIdle() {
        if (active != null) {
            return;
        }
        BuildJob next = queue.pollFirst();
        if (next == null) {
            return;
        }
        active = next;
        next.state(BuildJob.State.RUNNING);
        ticksSinceCheckpoint = 0;
        if (next.journal() != null) {
            try {
                next.journal().begin(next.id(), next.totalBlocks());
            } catch (IOException e) {
                plugin.getLogger().warning("could not open job journal for " + next.id() + ": " + e.getMessage());
            }
        }
        if (config.ui().bossBar()) {
            bar = Bukkit.createBossBar(barTitle(next), BarColor.PURPLE, BarStyle.SEGMENTED_20);
            Player owner = Bukkit.getPlayer(next.owner());
            if (owner != null) {
                bar.addPlayer(owner);
            }
            bar.setVisible(true);
        }
        notifyOwner(next, Text.success("Build started: " + next.totalBlocks() + " blocks."));
    }

    /** Called once per server tick by the plugin's repeating task. */
    public void tick() {
        BuildJob job = active;
        if (job == null) {
            return;
        }
        if (job.state() == BuildJob.State.PAUSED) {
            return;
        }
        if (MemoryGuard.overCap(config.execution().memoryCapPercent())) {
            job.state(BuildJob.State.PAUSED);
            notifyOwner(job, Text.warn("Build paused: heap usage is at " + MemoryGuard.usedPercent()
                    + "% (cap " + config.execution().memoryCapPercent() + "%). It resumes when memory frees up."));
            if (config.safety().auditLog()) {
                plugin.getLogger().warning("BUILD auto-paused job=" + job.id()
                        + " heap=" + MemoryGuard.usedPercent() + "%");
            }
            return;
        }
        long startNanos = System.nanoTime();
        int budget = job.throttle().recommendedBudget();
        List<Map.Entry<Pos, BlockRef>> batch = job.cursor().nextBatch(budget);
        int placed = drain(job, batch);
        if (placed < batch.size()) {
            job.cursor().seek(job.cursor().applied() - (batch.size() - placed));
        }
        long elapsedMillis = (System.nanoTime() - startNanos) / 1_000_000L;
        job.throttle().recordTick(elapsedMillis, placed);
        job.lastApplied(job.cursor().applied());

        if (bar != null) {
            bar.setProgress(Math.min(1.0, job.progress()));
            bar.setTitle(barTitle(job));
        }

        if (++ticksSinceCheckpoint >= CHECKPOINT_EVERY_TICKS && job.journal() != null) {
            ticksSinceCheckpoint = 0;
            try {
                job.journal().checkpoint(job.cursor().applied());
            } catch (IOException ignored) {
                // A failed checkpoint never aborts placement; the job simply restarts from 0 on boot.
            }
        }

        if (job.cursor().done()) {
            finish(job);
        }
    }

    /**
     * Write one batch, honouring the loaded-chunk policy and the per-tick chunk-load limit. Returns
     * how many entries were written; the caller rewinds the cursor for the remainder so the next tick
     * retries them.
     */
    private int drain(BuildJob job, List<Map.Entry<Pos, BlockRef>> batch) {
        boolean requireLoaded = config.execution().requireLoadedChunks();
        int chunkBudget = Math.max(1, config.execution().chunksPerTick());
        java.util.Set<Long> touchedChunks = new java.util.HashSet<>();
        int placed = 0;
        for (Map.Entry<Pos, BlockRef> e : batch) {
            Pos p = e.getKey();
            long chunkKey = (((long) (p.x() >> 4)) << 32) ^ (p.z() >> 4);
            boolean loaded = job.world().isChunkLoaded(p.x() >> 4, p.z() >> 4);
            if (!loaded) {
                if (requireLoaded) {
                    break; // never force-load: suspend the rest of the batch
                }
                if (!touchedChunks.contains(chunkKey) && touchedChunks.size() >= chunkBudget) {
                    break; // reached the per-tick force-load budget; continue next tick
                }
            }
            touchedChunks.add(chunkKey);
            BlockRef ref = e.getValue();
            BlockRef before = BlockWriter.write(job.world(), p.x(), p.y(), p.z(), ref);
            job.recordUndo(p, before, ref);
            placed++;
        }
        return placed;
    }

    /** Pause the running job (or a queued job) by id. Returns true when something changed. */
    public synchronized boolean pause(String jobId) {
        BuildJob job = find(jobId);
        if (job == null || job.state() == BuildJob.State.PAUSED) {
            return false;
        }
        job.state(BuildJob.State.PAUSED);
        notifyOwner(job, Text.warn("Build paused."));
        if (config.safety().auditLog()) {
            plugin.getLogger().info("BUILD paused job=" + job.id());
        }
        return true;
    }

    /** Resume a paused job by id. Returns true when something changed. */
    public synchronized boolean resume(String jobId) {
        BuildJob job = find(jobId);
        if (job == null || job.state() != BuildJob.State.PAUSED) {
            return false;
        }
        job.state(BuildJob.State.RUNNING);
        notifyOwner(job, Text.success("Build resumed."));
        if (config.safety().auditLog()) {
            plugin.getLogger().info("BUILD resumed job=" + job.id());
        }
        return true;
    }

    private BuildJob find(String jobId) {
        if (jobId == null) {
            return null;
        }
        if (active != null && active.id().startsWith(jobId)) {
            return active;
        }
        for (BuildJob j : queue) {
            if (j.id().startsWith(jobId)) {
                return j;
            }
        }
        return null;
    }

    private void finish(BuildJob job) {
        job.state(BuildJob.State.DONE);
        undoService.record(job.owner(), job.snapshot(job.prompt()));
        clearJournal(job);
        removeBar();
        active = null;
        notifyOwner(job, Text.success("Build complete: " + job.totalBlocks() + " blocks placed."));
        if (config.safety().auditLog()) {
            plugin.getLogger().info("BUILD done job=" + job.id() + " owner=" + job.ownerName()
                    + " blocks=" + job.totalBlocks() + " world=" + job.world().getName());
        }
        onJobEnded(job);
        startNextIfIdle();
    }

    /** Cancel a queued or running job by id. Returns true when something was cancelled. */
    public synchronized boolean cancel(String jobId) {
        if (active != null && active.id().equals(jobId)) {
            BuildJob job = active;
            job.state(BuildJob.State.CANCELLED);
            clearJournal(job);
            removeBar();
            active = null;
            notifyOwner(job, Text.warn("Build cancelled."));
            onJobEnded(job);
            startNextIfIdle();
            return true;
        }
        boolean removed = queue.removeIf(j -> j.id().equals(jobId));
        if (removed) {
            plugin.getLogger().info("BUILD cancelled queued job=" + jobId);
        }
        return removed;
    }

    /** Global "stop all jobs": clear the queue and cancel the running job. */
    public synchronized int stopAll() {
        int count = queue.size() + (active != null ? 1 : 0);
        for (BuildJob j : queue) {
            j.state(BuildJob.State.CANCELLED);
            clearJournal(j);
        }
        queue.clear();
        if (active != null) {
            active.state(BuildJob.State.CANCELLED);
            clearJournal(active);
            notifyOwner(active, Text.warn("Build stopped by an administrator."));
            onJobEnded(active);
            active = null;
        }
        removeBar();
        return count;
    }

    public synchronized boolean isIdle() {
        return active == null && queue.isEmpty();
    }

    public synchronized BuildJob active() {
        return active;
    }

    public synchronized List<BuildJob> queued() {
        return new ArrayList<>(queue);
    }

    /** Snapshot of running + queued jobs for the job manager UI. */
    public synchronized List<BuildJob> all() {
        List<BuildJob> all = new ArrayList<>();
        if (active != null) {
            all.add(active);
        }
        all.addAll(queue);
        return all;
    }

    private void removeBar() {
        if (bar != null) {
            bar.removeAll();
            bar.setVisible(false);
            bar = null;
        }
    }

    private String barTitle(BuildJob job) {
        return "Building " + (int) (job.progress() * 100) + "%  (" + job.cursor().applied()
                + "/" + job.totalBlocks() + ")";
    }

    private void clearJournal(BuildJob job) {
        if (job.journal() != null) {
            try {
                job.journal().clear();
            } catch (IOException ignored) {
                // best effort
            }
        }
    }

    private void notifyOwner(BuildJob job, net.kyori.adventure.text.Component message) {
        Player owner = Bukkit.getPlayer(job.owner());
        if (owner != null) {
            owner.sendMessage(message);
        }
    }

    public void addBarViewer(Player player) {
        if (bar != null) {
            bar.addPlayer(player);
        }
    }
}
