package com.victus.builder.exec;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.Optional;

/**
 * On-disk checkpoint for a running placement job, so a mid-job server restart resumes instead of
 * re-placing from the first block. The journal is tiny (job id, total, applied) and is rewritten
 * atomically after each checkpoint.
 *
 * <p>Paper-free; the Paper task owns the lifecycle and calls {@link #checkpoint(int)} on a throttle
 * interval rather than every tick.</p>
 */
public final class JobJournal {

    private static final String MAGIC = "VICTUSJOB";
    private static final int VERSION = 1;

    /** A parsed journal. {@code applied} is the number of blocks already written. */
    public record Checkpoint(String jobId, int total, int applied, long updatedAt) { }

    private final Path file;
    private String jobId;
    private int total;

    public JobJournal(Path file) {
        this.file = file;
    }

    public Path file() {
        return file;
    }

    /** Start (or restart) a journal for a job of {@code total} blocks. */
    public void begin(String jobId, int total) throws IOException {
        this.jobId = jobId;
        this.total = Math.max(0, total);
        write(0);
    }

    /** Record how many blocks have been written so far. */
    public void checkpoint(int applied) throws IOException {
        if (jobId == null) {
            throw new IllegalStateException("begin() must be called before checkpoint()");
        }
        write(Math.max(0, Math.min(total, applied)));
    }

    /** Read the existing checkpoint, or empty when there is no journal / it is corrupt. */
    public Optional<Checkpoint> read() throws IOException {
        if (!Files.isRegularFile(file)) {
            return Optional.empty();
        }
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        if (lines.isEmpty() || !lines.get(0).startsWith(MAGIC)) {
            return Optional.empty();
        }
        String job = null;
        int total = 0;
        int applied = 0;
        long updated = 0;
        for (int i = 1; i < lines.size(); i++) {
            String[] kv = lines.get(i).split("\\|", 2);
            if (kv.length != 2) {
                continue;
            }
            switch (kv[0]) {
                case "job" -> job = kv[1];
                case "total" -> total = parseInt(kv[1], 0);
                case "applied" -> applied = parseInt(kv[1], 0);
                case "updated" -> updated = parseLong(kv[1], 0);
                default -> { /* ignore unknown keys for forward-compatibility */ }
            }
        }
        if (job == null) {
            return Optional.empty();
        }
        return Optional.of(new Checkpoint(job, total, applied, updated));
    }

    /** Delete the journal (job finished or cancelled). */
    public void clear() throws IOException {
        jobId = null;
        total = 0;
        Files.deleteIfExists(file);
    }

    /** Resume a previously-read checkpoint into this instance (so checkpoints can continue). */
    public void resume(Checkpoint checkpoint) {
        this.jobId = checkpoint.jobId();
        this.total = checkpoint.total();
    }

    private void write(int applied) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append(MAGIC).append('|').append(VERSION).append('\n');
        sb.append("job|").append(jobId).append('\n');
        sb.append("total|").append(total).append('\n');
        sb.append("applied|").append(applied).append('\n');
        sb.append("updated|").append(System.currentTimeMillis()).append('\n');

        if (file.getParent() != null) {
            Files.createDirectories(file.getParent());
        }
        Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
        Files.writeString(tmp, sb.toString(), StandardCharsets.UTF_8);
        try {
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException atomicUnsupported) {
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static int parseInt(String s, int fallback) {
        try {
            return Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static long parseLong(String s, long fallback) {
        try {
            return Long.parseLong(s.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }
}
