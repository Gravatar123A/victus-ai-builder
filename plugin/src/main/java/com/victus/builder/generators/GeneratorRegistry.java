package com.victus.builder.generators;

import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Section;
import com.victus.builder.dsl.StyleBible;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Registry of procedural generators. Extend by calling {@link #register(Generator)}. */
public final class GeneratorRegistry {

    private final Map<String, Generator> byName = new LinkedHashMap<>();

    public GeneratorRegistry register(Generator generator) {
        byName.put(generator.name(), generator);
        return this;
    }

    public Generator get(String name) {
        return byName.get(name);
    }

    public boolean has(String name) {
        return byName.containsKey(name);
    }

    public Set<String> names() {
        return Collections.unmodifiableSet(byName.keySet());
    }

    public Map<String, List<ParamSpec>> catalogue() {
        Map<String, List<ParamSpec>> out = new LinkedHashMap<>();
        byName.forEach((name, g) -> out.put(name, g.params()));
        return out;
    }

    /** Expand one section through its generator, or an empty list if unknown/unsupported. */
    public List<BuildOp> generate(Section section, StyleBible style, Palette palette) {
        Generator g = section.generator() == null ? null : byName.get(section.generator());
        if (g == null) {
            return List.of();
        }
        GenContext ctx = new GenContext(section, style, palette);
        return g.generate(ctx);
    }

    /** Registry pre-populated with the standard Victus generator library. */
    public static GeneratorRegistry defaults() {
        GeneratorRegistry r = new GeneratorRegistry();
        Generators.registerDefaults(r);
        return r;
    }
}
