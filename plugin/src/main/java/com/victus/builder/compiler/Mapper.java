package com.victus.builder.compiler;

import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.List;

/**
 * A chain of {@link Frame}s. Index 0 is the outermost frame (applied last); the most recently added
 * frame is the innermost (applied first). This matches nesting: a combinator frame added while
 * walking into a nested op must transform before the enclosing frames.
 */
public final class Mapper {

    private final List<Frame> frames; // outermost first

    public Mapper() {
        this(List.of());
    }

    private Mapper(List<Frame> frames) {
        this.frames = frames;
    }

    /** Add an inner frame (becomes the new innermost). */
    public Mapper inner(Frame frame) {
        List<Frame> next = new ArrayList<>(frames);
        next.add(frame);
        return new Mapper(next);
    }

    public Vec3 point(Vec3 p) {
        Vec3 v = p;
        for (int i = frames.size() - 1; i >= 0; i--) {
            v = frames.get(i).point(v);
        }
        return v;
    }

    public String facing(String facing) {
        String f = facing;
        for (int i = frames.size() - 1; i >= 0; i--) {
            f = frames.get(i).facing(f);
        }
        return f;
    }

    public String axis(String axis) {
        String a = axis;
        for (int i = frames.size() - 1; i >= 0; i--) {
            a = frames.get(i).axis(a);
        }
        return a;
    }
}
