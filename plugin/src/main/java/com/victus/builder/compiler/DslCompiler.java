package com.victus.builder.compiler;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.dsl.OpBounds;
import com.victus.builder.dsl.Section;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.generators.GeneratorRegistry;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Compiles a {@link BuildPlan} into an optimized {@link CompiledPlan}:
 * <ul>
 *   <li>expands {@code repeat}/{@code mirror}/{@code rotate}/{@code group} combinators,</li>
 *   <li>expands sections that name a generator (via {@link GeneratorRegistry}),</li>
 *   <li>applies the plan rotation/mirror and the anchor, yielding absolute coordinates,</li>
 *   <li>computes bounds, an estimated block count, and a material histogram.</li>
 * </ul>
 * Deduplication to a final voxel set happens in the executor; here we keep the op stream (which is
 * cheaper and resumable) and estimate costs from it.
 */
public final class DslCompiler {

    private DslCompiler() {
    }

    public static CompiledPlan compile(BuildPlan plan, GeneratorRegistry registry) {
        List<String> warnings = new ArrayList<>();
        Mapper mapper = new Mapper().inner(
                Frame.plan(plan.rotationOrZero(), plan.mirrorOrNone(), plan.anchor()));

        List<BuildOp> roots = new ArrayList<>();
        if (plan.hasOps()) {
            roots.addAll(plan.ops());
        }
        if (plan.hasSections()) {
            for (Section section : plan.sections()) {
                if (!section.ops().isEmpty()) {
                    roots.addAll(section.ops());
                    continue;
                }
                if (section.generator() != null) {
                    List<BuildOp> generated = registry == null
                            ? List.of()
                            : registry.generate(section, plan.styleBible(), plan.palette());
                    if (generated.isEmpty()) {
                        warnings.add("section '" + section.id() + "' produced no ops (generator '"
                                + section.generator() + "' unknown or empty)");
                    }
                    roots.addAll(generated);
                } else {
                    warnings.add("section '" + section.id() + "' has neither ops nor a generator");
                }
            }
        }

        List<BuildOp> compiled = new ArrayList<>();
        for (BuildOp op : roots) {
            flatten(op, mapper, compiled, warnings, 0);
        }

        Bounds bounds = OpBounds.union(compiled);
        long blocks = BlockEstimator.sum(compiled);
        Map<String, Long> materials = new LinkedHashMap<>();
        for (BuildOp op : compiled) {
            BlockEstimator.materialsOp(op).forEach((k, v) -> materials.merge(k, v, Long::sum));
        }

        return new CompiledPlan(plan, compiled, bounds, blocks, materials, warnings);
    }

    private static void flatten(BuildOp op, Mapper mapper, List<BuildOp> out, List<String> warnings, int depth) {
        if (depth > 16) {
            warnings.add("combinator nesting depth exceeded at " + com.victus.builder.dsl.BuildOps.tagOf(op));
            return;
        }
        switch (op) {
            case BuildOp.Repeat r -> {
                int count = Math.max(0, r.count());
                for (int i = 0; i < count; i++) {
                    Mapper mi = mapper.inner(new Frame(0, "none", r.step().mul(i)));
                    for (BuildOp child : r.ops()) {
                        flatten(child, mi, out, warnings, depth + 1);
                    }
                }
            }
            case BuildOp.Mirror m -> {
                for (BuildOp child : m.ops()) {
                    flatten(child, mapper, out, warnings, depth + 1);
                }
                if (Boolean.TRUE.equals(m.copy())) {
                    Vec3 origin = m.origin() == null ? Vec3.ZERO : m.origin();
                    Vec3 offset = switch (m.axis() == null ? "none" : m.axis()) {
                        case "x" -> new Vec3(2 * origin.x(), 0, 0);
                        case "z" -> new Vec3(0, 0, 2 * origin.z());
                        default -> Vec3.ZERO;
                    };
                    Mapper reflected = mapper.inner(new Frame(0, m.axis(), offset));
                    for (BuildOp child : m.ops()) {
                        flatten(child, reflected, out, warnings, depth + 1);
                    }
                }
            }
            case BuildOp.Rotate r -> {
                Vec3 origin = r.origin() == null ? Vec3.ZERO : r.origin();
                Vec3 offset = origin.subtract(origin.rotateY(r.degrees()));
                Mapper rotated = mapper.inner(new Frame(r.degrees(), "none", offset));
                for (BuildOp child : r.ops()) {
                    flatten(child, rotated, out, warnings, depth + 1);
                }
            }
            case BuildOp.Group g -> {
                for (BuildOp child : g.ops()) {
                    flatten(child, mapper, out, warnings, depth + 1);
                }
            }
            default -> out.add(OpMapper.map(op, mapper));
        }
    }
}
