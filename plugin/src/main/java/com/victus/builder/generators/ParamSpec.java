package com.victus.builder.generators;

/** A single generator parameter, used for validation and to describe the library to the model. */
public record ParamSpec(String name, String type, boolean required, String description) {

    public static ParamSpec optional(String name, String type, String description) {
        return new ParamSpec(name, type, false, description);
    }

    public static ParamSpec required(String name, String type, String description) {
        return new ParamSpec(name, type, true, description);
    }
}
