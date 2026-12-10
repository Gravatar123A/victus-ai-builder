package com.victus.builder.dsl;

import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;

/**
 * Tag registry and traversal helpers for {@link BuildOp}. Keeps the {@code op} string ↔ record class
 * mapping in one place so the JSON adapter and the validator agree.
 */
public final class BuildOps {

    private static final Map<String, Class<? extends BuildOp>> BY_TAG = new LinkedHashMap<>();
    private static final Map<Class<? extends BuildOp>, String> TAG_OF = new HashMap<>();

    private BuildOps() {
    }

    private static void reg(String tag, Class<? extends BuildOp> type) {
        BY_TAG.put(tag, type);
        TAG_OF.put(type, tag);
    }

    static {
        reg("set", BuildOp.Set.class);
        reg("fill", BuildOp.Fill.class);
        reg("hollow_box", BuildOp.HollowBox.class);
        reg("walls", BuildOp.Walls.class);
        reg("line", BuildOp.Line.class);
        reg("polyline", BuildOp.Polyline.class);
        reg("circle", BuildOp.Circle.class);
        reg("ring", BuildOp.Ring.class);
        reg("sphere", BuildOp.Sphere.class);
        reg("ellipsoid", BuildOp.Ellipsoid.class);
        reg("cylinder", BuildOp.Cylinder.class);
        reg("cone", BuildOp.Cone.class);
        reg("pyramid", BuildOp.Pyramid.class);
        reg("dome", BuildOp.Dome.class);
        reg("torus", BuildOp.Torus.class);
        reg("arch", BuildOp.Arch.class);
        reg("stairs", BuildOp.Stairs.class);
        reg("spiral_stairs", BuildOp.SpiralStairs.class);
        reg("columns", BuildOp.Columns.class);
        reg("roof", BuildOp.Roof.class);
        reg("replace", BuildOp.Replace.class);
        reg("gradient", BuildOp.Gradient.class);
        reg("noise", BuildOp.Noise.class);
        reg("weighted_random", BuildOp.WeightedRandom.class);
        reg("repeat", BuildOp.Repeat.class);
        reg("mirror", BuildOp.Mirror.class);
        reg("rotate", BuildOp.Rotate.class);
        reg("stamp", BuildOp.Stamp.class);
        reg("sign", BuildOp.Sign.class);
        reg("banner", BuildOp.Banner.class);
        reg("item_frame", BuildOp.ItemFrame.class);
        reg("container", BuildOp.Container.class);
        reg("light", BuildOp.Light.class);
        reg("terraform", BuildOp.Terraform.class);
        reg("erase", BuildOp.Erase.class);
        reg("group", BuildOp.Group.class);
    }

    public static Class<? extends BuildOp> typeFor(String tag) {
        return BY_TAG.get(tag);
    }

    public static String tagOf(BuildOp op) {
        String tag = TAG_OF.get(op.getClass());
        if (tag == null) {
            throw new IllegalArgumentException("Unknown BuildOp type: " + op.getClass());
        }
        return tag;
    }

    public static Set<String> knownTags() {
        return Collections.unmodifiableSet(BY_TAG.keySet());
    }

    public static boolean isKnown(String tag) {
        return BY_TAG.containsKey(tag);
    }

    /**
     * Depth-first walk of an op tree, invoking {@code visitor} for the op and every nested op
     * (inside repeat/mirror/rotate/group). The visitor is called for containers before children.
     */
    public static void walk(BuildOp op, Consumer<BuildOp> visitor) {
        visitor.accept(op);
        for (BuildOp child : children(op)) {
            walk(child, visitor);
        }
    }

    /** Direct nested ops of a combinator, or an empty list. */
    public static java.util.List<BuildOp> children(BuildOp op) {
        return switch (op) {
            case BuildOp.Repeat r -> r.ops();
            case BuildOp.Mirror m -> m.ops();
            case BuildOp.Rotate r -> r.ops();
            case BuildOp.Group g -> g.ops();
            default -> java.util.List.of();
        };
    }

    public static int depth(BuildOp op) {
        int max = 0;
        for (BuildOp child : children(op)) {
            max = Math.max(max, 1 + depth(child));
        }
        return max;
    }
}
