package com.victus.builder.json;

/** Thrown when a plan/op fails to parse or serialize. */
public class BuildDslException extends RuntimeException {

    public BuildDslException(String message) {
        super(message);
    }

    public BuildDslException(String message, Throwable cause) {
        super(message, cause);
    }
}
