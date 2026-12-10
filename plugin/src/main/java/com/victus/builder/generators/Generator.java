package com.victus.builder.generators;

import com.victus.builder.dsl.BuildOp;

import java.util.List;

/**
 * A parameterized, tested procedural generator. Generators compose high-level DSL ops (including
 * other generators' outputs) instead of hand-placing blocks, which is what makes builds reliable.
 */
public interface Generator {

    /** Stable registry name referenced by {@code section.generator}. */
    String name();

    /** Declared parameters, for validation and for describing the library to the model. */
    List<ParamSpec> params();

    /** Produce DSL ops for one section. Coordinates are relative to the plan anchor. */
    List<BuildOp> generate(GenContext ctx);
}
