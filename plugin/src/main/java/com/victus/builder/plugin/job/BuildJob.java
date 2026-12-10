package com.victus.builder.plugin.job;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.exec.JobJournal;
import com.victus.builder.exec.PlacementCursor;
import com.victus.builder.exec.Pos;
import com.victus.builder.exec.TickThrottle;
import com.victus.builder.exec.UndoSnapshot;
import org.bukkit.World;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * A single placement job: the expanded, deduplicated block list plus the resumable cursor and
 * auto-throttle, together with the undo entries accumulated as blocks are written.
 *
 * <p>Execution order, counters and the undo journal are Paper-free; only the world reference is
 * Bukkit.</p>
 */
public final class BuildJob {

    public enum State { QUEUED, RUNNING, PAUSED, DONE, CANCELLED, FAILED }

    private final String id;
    private final UUID owner;
    private final String ownerName;
    private final World world;
    private final String prompt;
    private final List<Map.Entry<Pos, BlockRef>> entries;
    private final PlacementCursor cursor;
    private final TickThrottle throttle;
    private final JobJournal journal;
    private final int totalBlocks;
    private final List<UndoSnapshot.Entry> undoEntries = new ArrayList<>();

    private volatile State state = State.QUEUED;
    private long startedAt;
    private long finishedAt;
    private int lastApplied;

    public BuildJob(String id, UUID owner, String ownerName, World world, String prompt,
                    List<Map.Entry<Pos, BlockRef>> entries, TickThrottle throttle, JobJournal journal) {
        this.id = id;
        this.owner = owner;
        this.ownerName = ownerName;
        this.world = world;
        this.prompt = prompt;
        this.entries = entries == null ? List.of() : entries;
        this.cursor = new PlacementCursor(this.entries);
        this.throttle = throttle == null ? new TickThrottle(null) : throttle;
        this.journal = journal;
        this.totalBlocks = this.entries.size();
    }

    public String id() {
        return id;
    }

    public UUID owner() {
        return owner;
    }

    public String ownerName() {
        return ownerName;
    }

    public World world() {
        return world;
    }

    public String prompt() {
        return prompt;
    }

    /** The expanded block writes in placement order (used for previews and export). */
    public List<Map.Entry<Pos, BlockRef>> entries() {
        return entries;
    }

    public PlacementCursor cursor() {
        return cursor;
    }

    public TickThrottle throttle() {
        return throttle;
    }

    public JobJournal journal() {
        return journal;
    }

    public int totalBlocks() {
        return totalBlocks;
    }

    public State state() {
        return state;
    }

    public void state(State next) {
        this.state = next;
        if (next == State.RUNNING && startedAt == 0) {
            startedAt = System.currentTimeMillis();
        }
        if (next == State.DONE || next == State.CANCELLED || next == State.FAILED) {
            finishedAt = System.currentTimeMillis();
        }
    }

    public long startedAt() {
        return startedAt;
    }

    public long finishedAt() {
        return finishedAt;
    }

    public int lastApplied() {
        return lastApplied;
    }

    public void lastApplied(int n) {
        this.lastApplied = n;
    }

    /** Record the pre/post image of one written position for undo. */
    public void recordUndo(Pos pos, BlockRef before, BlockRef after) {
        undoEntries.add(new UndoSnapshot.Entry(pos, before, after));
    }

    /** Build an immutable undo snapshot for this job. */
    public UndoSnapshot snapshot(String label) {
        return new UndoSnapshot(id, label, System.currentTimeMillis(), new ArrayList<>(undoEntries));
    }

    public double progress() {
        return cursor.progress();
    }
}
