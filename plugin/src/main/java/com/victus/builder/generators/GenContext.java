package com.victus.builder.generators;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Section;
import com.victus.builder.dsl.StyleBible;
import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Everything a generator needs: the section being built, the shared style bible and palette, plus
 * defensive parameter coercion (JSON numbers arrive as doubles).
 */
public final class GenContext {

    private final Section section;
    private final StyleBible style;
    private final Palette palette;
    private final Map<String, Object> params;
    private final List<String> warnings = new ArrayList<>();

    public GenContext(Section section, StyleBible style, Palette palette) {
        this.section = section;
        this.style = style == null ? new StyleBible(null, null, null, null, null, null, null, null) : style;
        this.palette = palette == null ? new Palette(null, List.of(), Map.of()) : palette;
        this.params = section.params() == null ? Map.of() : section.params();
    }

    public Section section() {
        return section;
    }

    public StyleBible style() {
        return style;
    }

    public Palette palette() {
        return palette;
    }

    /** The section's region, or null when the planner did not supply one. */
    public Bounds bounds() {
        return section.bounds();
    }

    /** Map of params (copy). */
    public Map<String, Object> params() {
        return params;
    }

    public List<String> warnings() {
        return warnings;
    }

    // ---- coercion ------------------------------------------------------------

    public int i(String key, int fallback) {
        Object v = params.get(key);
        return v == null ? fallback : (int) Math.round(num(v, fallback));
    }

    public double d(String key, double fallback) {
        Object v = params.get(key);
        return v == null ? fallback : num(v, fallback);
    }

    public String s(String key, String fallback) {
        Object v = params.get(key);
        return v == null ? fallback : String.valueOf(v);
    }

    public boolean b(String key, boolean fallback) {
        Object v = params.get(key);
        if (v == null) {
            return fallback;
        }
        if (v instanceof Boolean bool) {
            return bool;
        }
        return Boolean.parseBoolean(String.valueOf(v));
    }

    @SuppressWarnings("unchecked")
    public Vec3 v(String key) {
        Object v = params.get(key);
        if (v instanceof Vec3 vec) {
            return vec;
        }
        if (v instanceof Map<?, ?> m) {
            return new Vec3(asInt(m.get("x")), asInt(m.get("y")), asInt(m.get("z")));
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    public Bounds region(String key) {
        Object v = params.get(key);
        if (v instanceof Bounds b) {
            return b;
        }
        if (v instanceof Map<?, ?> m) {
            Object min = m.get("min");
            Object max = m.get("max");
            if (min instanceof Map<?, ?> mn && max instanceof Map<?, ?> mx) {
                return new Bounds(
                        new Vec3(asInt(mn.get("x")), asInt(mn.get("y")), asInt(mn.get("z"))),
                        new Vec3(asInt(mx.get("x")), asInt(mx.get("y")), asInt(mx.get("z"))));
            }
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    public List<String> keys(String key, List<String> fallback) {
        Object v = params.get(key);
        if (v instanceof List<?> list) {
            List<String> out = new ArrayList<>();
            for (Object o : list) {
                out.add(String.valueOf(o));
            }
            return out;
        }
        return fallback;
    }

    // ---- palette helpers -----------------------------------------------------

    /** A fill source for a palette key named by {@code param} or {@code defKey}, falling back to a group. */
    public FillSource rep(String param, String defKey, String group) {
        String key = s(param, defKey);
        if (palette.find(key) == null) {
            List<Palette.Entry> g = palette.group(group);
            if (!g.isEmpty()) {
                return FillSource.blend(group);
            }
            warnings.add("palette key '" + key + "' not found; using " + defKey);
        }
        return FillSource.of(new BlockRef(key));
    }

    public BlockRef block(String param, String defKey) {
        return new BlockRef(s(param, defKey));
    }

    public FillSource fill(String key) {
        return FillSource.of(new BlockRef(key));
    }

    /** Resolve a palette group's block ids (for gradient keys). */
    public List<String> groupKeys(String group) {
        List<String> out = new ArrayList<>();
        for (Palette.Entry e : palette.group(group)) {
            out.add(e.id());
        }
        return out;
    }

    // ---- numeric -------------------------------------------------------------

    private static double num(Object v, double fallback) {
        if (v instanceof Number n) {
            return n.doubleValue();
        }
        try {
            return Double.parseDouble(String.valueOf(v));
        } catch (RuntimeException e) {
            return fallback;
        }
    }

    private static int asInt(Object v) {
        if (v instanceof Number n) {
            return n.intValue();
        }
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (RuntimeException e) {
            return 0;
        }
    }

    /** Convenience: evenly spaced positions between two points. */
    public static List<Vec3> spacing(Vec3 from, Vec3 to, int spacing) {
        List<Vec3> out = new ArrayList<>();
        int steps = (int) Math.floor(
                Math.max(Math.abs(to.x() - from.x()), Math.abs(to.z() - from.z())) / Math.max(1, spacing));
        for (int i = 0; i <= steps; i++) {
            double t = steps == 0 ? 0 : (double) i / steps;
            out.add(new Vec3(
                    (int) Math.round(from.x() + (to.x() - from.x()) * t),
                    (int) Math.round(from.y() + (to.y() - from.y()) * t),
                    (int) Math.round(from.z() + (to.z() - from.z()) * t)));
        }
        return out;
    }

    public static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i + 1 < kv.length; i += 2) {
            m.put(String.valueOf(kv[i]), kv[i + 1]);
        }
        return m;
    }
}
