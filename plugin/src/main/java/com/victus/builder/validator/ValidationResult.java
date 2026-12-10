package com.victus.builder.validator;

import com.victus.builder.dsl.Bounds;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

/** The outcome of validating a plan: a list of issues plus a couple of computed facts. */
public final class ValidationResult {

    private final List<ValidationIssue> issues;
    private final Bounds computedBounds;   // relative
    private final long estimatedBlocks;

    public ValidationResult(List<ValidationIssue> issues, Bounds computedBounds, long estimatedBlocks) {
        this.issues = List.copyOf(issues);
        this.computedBounds = computedBounds;
        this.estimatedBlocks = estimatedBlocks;
    }

    public static ValidationResult ok(Bounds bounds, long blocks) {
        return new ValidationResult(List.of(), bounds, blocks);
    }

    public List<ValidationIssue> issues() {
        return issues;
    }

    public Bounds computedBounds() {
        return computedBounds;
    }

    public long estimatedBlocks() {
        return estimatedBlocks;
    }

    public boolean isValid() {
        return issues.stream().noneMatch(ValidationIssue::isError);
    }

    public boolean hasErrors() {
        return !isValid();
    }

    public List<ValidationIssue> errors() {
        return issues.stream().filter(ValidationIssue::isError).collect(Collectors.toList());
    }

    public List<ValidationIssue> warnings() {
        return issues.stream().filter(i -> i.severity() == Severity.WARNING).collect(Collectors.toList());
    }

    /** Human-readable, one issue per line. */
    public String summary() {
        if (issues.isEmpty()) {
            return "OK";
        }
        return issues.stream()
                .map(i -> i.severity() + " " + i.code() + (i.path() == null ? "" : " @ " + i.path()) + ": " + i.message())
                .collect(Collectors.joining("\n"));
    }

    /** Issues as a list of maps, ready to JSON-serialize back to the model. */
    public List<java.util.Map<String, Object>> asModelFeedback() {
        List<java.util.Map<String, Object>> out = new ArrayList<>();
        for (ValidationIssue i : issues) {
            var m = new java.util.LinkedHashMap<String, Object>();
            m.put("severity", i.severity().name().toLowerCase());
            m.put("code", i.code());
            m.put("path", i.path());
            m.put("message", i.message());
            if (i.hint() != null) {
                m.put("hint", i.hint());
            }
            out.add(m);
        }
        return out;
    }
}
