package com.victus.builder.plugin.history;

import com.victus.builder.exec.HistoryManager;
import com.victus.builder.exec.UndoSnapshot;
import com.victus.builder.plugin.BlockWriter;
import org.bukkit.Bukkit;
import org.bukkit.World;
import org.bukkit.entity.Player;
import org.bukkit.plugin.Plugin;
import com.victus.builder.plugin.BuilderConfig;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Per-player undo/redo. History is kept per owner (a player's own jobs, as the permissions model
 * says), and application to the world happens on the global region thread. The actual stack logic
 * lives in the Paper-free {@link HistoryManager}; this class is the Bukkit side.
 */
public final class UndoService {

    private final Plugin plugin;
    private volatile BuilderConfig config;
    private final Map<UUID, HistoryManager> byOwner = new ConcurrentHashMap<>();

    public UndoService(Plugin plugin, BuilderConfig config) {
        this.plugin = plugin;
        this.config = config;
    }

    public void setConfig(BuilderConfig config) {
        this.config = config;
        // Rebuild stacks under the new retention policy, preserving existing entries.
        byOwner.replaceAll((id, old) -> {
            HistoryManager fresh = new HistoryManager(config.historyRetention());
            for (UndoSnapshot s : old.history()) {
                fresh.push(s);
            }
            return fresh;
        });
    }

    public HistoryManager forOwner(UUID owner) {
        return byOwner.computeIfAbsent(owner, id -> new HistoryManager(config.historyRetention()));
    }

    public void record(UUID owner, UndoSnapshot snapshot) {
        forOwner(owner).push(snapshot);
    }

    /** Undo the player's most recent job; returns the snapshot applied, or null. */
    public UndoSnapshot undo(UUID owner, World world) {
        HistoryManager h = forOwner(owner);
        return h.undo().map(snap -> {
            apply(world, snap, true);
            return snap;
        }).orElse(null);
    }

    /** Redo the player's most recently undone job; returns the snapshot applied, or null. */
    public UndoSnapshot redo(UUID owner, World world) {
        HistoryManager h = forOwner(owner);
        return h.redo().map(snap -> {
            apply(world, snap, false);
            return snap;
        }).orElse(null);
    }

    /** Panel history requests identify the exact job and work while its owner is offline. */
    public UndoSnapshot applyJob(UUID owner, World world, String jobId, boolean undo) {
        HistoryManager h = forOwner(owner);
        var snapshot = undo ? h.undo(jobId) : h.redo(jobId);
        return snapshot.map(snap -> {
            apply(world, snap, undo);
            return snap;
        }).orElse(null);
    }

    private void apply(World world, UndoSnapshot snap, boolean undo) {
        for (UndoSnapshot.Entry e : snap.entries()) {
            var pos = e.pos();
            var ref = undo ? e.before() : e.after();
            BlockWriter.write(world, pos.x(), pos.y(), pos.z(), ref);
        }
    }

    public boolean canUndo(UUID owner) {
        return forOwner(owner).canUndo();
    }

    public boolean canRedo(UUID owner) {
        return forOwner(owner).canRedo();
    }

    public void clear(UUID owner) {
        forOwner(owner).clear();
    }
}
