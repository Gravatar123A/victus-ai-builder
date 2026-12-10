package com.victus.builder.validator;

/**
 * A single, machine-readable validation finding. The gateway feeds these back to the model verbatim
 * (as JSON) so it can self-repair, hence the stable {@code code} + JSON {@code path}.
 */
public record ValidationIssue(
        String code,
        Severity severity,
        String path,
        String message,
        String hint) {

    public static ValidationIssue error(String code, String path, String message) {
        return new ValidationIssue(code, Severity.ERROR, path, message, null);
    }

    public static ValidationIssue error(String code, String path, String message, String hint) {
        return new ValidationIssue(code, Severity.ERROR, path, message, hint);
    }

    public static ValidationIssue warning(String code, String path, String message) {
        return new ValidationIssue(code, Severity.WARNING, path, message, null);
    }

    public boolean isError() {
        return severity == Severity.ERROR;
    }
}
