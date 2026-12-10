package com.victus.builder.exec;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JobJournalTest {

    @Test
    void writeReadRoundTrip(@TempDir Path dir) throws IOException {
        JobJournal j = new JobJournal(dir.resolve("job.journal"));
        j.begin("job-42", 1000);
        j.checkpoint(250);

        var cp = j.read().orElseThrow();
        assertEquals("job-42", cp.jobId());
        assertEquals(1000, cp.total());
        assertEquals(250, cp.applied());
        assertTrue(cp.updatedAt() > 0);
    }

    @Test
    void emptyWhenMissing(@TempDir Path dir) throws IOException {
        JobJournal j = new JobJournal(dir.resolve("none.journal"));
        assertTrue(j.read().isEmpty());
    }

    @Test
    void clearRemovesFile(@TempDir Path dir) throws IOException {
        Path f = dir.resolve("job.journal");
        JobJournal j = new JobJournal(f);
        j.begin("x", 10);
        assertTrue(Files.exists(f));
        j.clear();
        assertFalse(Files.exists(f));
        assertTrue(j.read().isEmpty());
    }

    @Test
    void checkpointIsClampedToTotal(@TempDir Path dir) throws IOException {
        JobJournal j = new JobJournal(dir.resolve("job.journal"));
        j.begin("x", 10);
        j.checkpoint(999);
        assertEquals(10, j.read().orElseThrow().applied());
    }

    @Test
    void corruptFileReadsEmpty(@TempDir Path dir) throws IOException {
        Path f = dir.resolve("bad.journal");
        Files.writeString(f, "not a journal\n");
        assertTrue(new JobJournal(f).read().isEmpty());
    }

    @Test
    void resumeKeepsWriting(@TempDir Path dir) throws IOException {
        JobJournal a = new JobJournal(dir.resolve("job.journal"));
        a.begin("j", 100);
        a.checkpoint(40);

        JobJournal b = new JobJournal(dir.resolve("job.journal"));
        b.resume(b.read().orElseThrow());
        b.checkpoint(70);
        assertEquals(70, b.read().orElseThrow().applied());
    }
}
