package com.victus.builder.validator;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.BuildOps;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.OpBounds;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Section;
import com.victus.builder.dsl.Selector;
import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Static validator for {@link BuildPlan}. Runs before compilation and again (on the compiler's
 * absolute output) before placement. Produces stable, model-feedable {@link ValidationIssue}s.
 *
 * <p>The validator is deliberately Paper-free so it runs offline in tests and in the gateway.</p>
 */
public final class PlanValidator {

    private final BlockCatalog catalog;
    private final ValidationLimits limits;
    private final RegionGuard regions;

    public PlanValidator(BlockCatalog catalog, ValidationLimits limits, RegionGuard regions) {
        this.catalog = catalog == null ? new DefaultBlockCatalog() : catalog;
        this.limits = limits == null ? ValidationLimits.defaults() : limits;
        this.regions = regions == null ? RegionGuard.allowAll() : regions;
    }

    public static PlanValidator defaults() {
        return new PlanValidator(new DefaultBlockCatalog(), ValidationLimits.defaults(), RegionGuard.allowAll());
    }

    // ------------------------------------------------------------------ plan

    public ValidationResult validate(BuildPlan plan) {
        List<ValidationIssue> issues = new ArrayList<>();
        if (plan == null) {
            issues.add(ValidationIssue.error("empty_plan", "$", "Plan is null"));
            return new ValidationResult(issues, null, 0);
        }

        if (plan.dsl() != null && !BuildPlan.DSL_ID.equals(plan.dsl())) {
            issues.add(ValidationIssue.error("bad_dsl_id", "$.dsl",
                    "Expected dsl '" + BuildPlan.DSL_ID + "' but found '" + plan.dsl() + "'"));
        }
        if (plan.version() != null && !BuildPlan.CURRENT_VERSION.equals(plan.version())) {
            issues.add(ValidationIssue.warning("unknown_version", "$.version",
                    "Plan declares version '" + plan.version() + "'; this build understands '"
                            + BuildPlan.CURRENT_VERSION + "'"));
        }
        if (plan.anchor() == null) {
            issues.add(ValidationIssue.error("missing_anchor", "$.anchor",
                    "anchor is required (use {x:0,y:0,z:0} for a relative plan)", "add anchor at the player's position"));
        }
        if (plan.world() != null && !limits.worldAllowed(plan.world())) {
            issues.add(ValidationIssue.error("world_not_allowed", "$.world",
                    "World '" + plan.world() + "' is not enabled for the builder"));
        }
        int rotation = plan.rotationOrZero();
        if (rotation % 90 != 0) {
            issues.add(ValidationIssue.error("bad_rotation", "$.rotation",
                    "rotation must be a multiple of 90, got " + rotation));
        }
        if (plan.mirror() != null && !Set.of("none", "x", "z").contains(plan.mirror())) {
            issues.add(ValidationIssue.error("bad_mirror", "$.mirror",
                    "mirror must be one of none|x|z, got '" + plan.mirror() + "'"));
        }
        if (!plan.hasOps() && !plan.hasSections()) {
            issues.add(ValidationIssue.error("empty_plan", "$",
                    "Plan has neither ops nor sections", "emit at least one op or section"));
        }

        Palette palette = plan.palette();
        validatePalette(palette, issues);
        Set<String> paletteKeys = palette == null ? Set.of() : palette.byId().keySet();

        validateSections(plan, paletteKeys, issues);

        // Gather all root ops, then validate each and accumulate union bounds.
        List<BuildOp> roots = new ArrayList<>();
        if (plan.hasOps()) {
            roots.addAll(plan.ops());
        }
        for (Section s : plan.sections()) {
            roots.addAll(s.ops());
        }

        int opBudget = limits.maxOpCount();
        int[] opCount = {0};
        Bounds union = null;
        for (int i = 0; i < roots.size(); i++) {
            BuildOp op = roots.get(i);
            String path = "$.ops[" + i + "]";
            Bounds b = validateOp(op, paletteKeys, path, issues, opCount, 0);
            if (b != null) {
                union = union == null ? b : union.include(b);
            }
            if (opCount[0] > opBudget) {
                issues.add(ValidationIssue.error("too_many_ops", path,
                        "Plan exceeds " + opBudget + " ops; split into sections or reduce detail"));
                break;
            }
        }
        // Include section bounds (they may be larger than any single op).
        for (Section s : plan.sections()) {
            if (s.bounds() != null) {
                union = union == null ? s.bounds() : union.include(s.bounds());
            }
        }

        if (union != null) {
            validateBoundsAgainstLimits(union, plan.anchor(), issues);
            // Each section must sit inside the plan footprint.
            if (plan.bounds() != null) {
                for (Section s : plan.sections()) {
                    if (s.bounds() != null && !plan.bounds().contains(s.bounds())) {
                        issues.add(ValidationIssue.warning("section_outside_footprint",
                                "$.sections[" + s.id() + "].bounds",
                                "Section bounds " + s.bounds() + " extend past the plan footprint " + plan.bounds()));
                    }
                }
            }
            if (regions != null && plan.anchor() != null) {
                Bounds absolute = union.translate(plan.anchor());
                if (!regions.isInsideBorder(absolute)) {
                    issues.add(ValidationIssue.error("outside_world_border", "$.bounds",
                            "Plan would write outside the world border"));
                }
            }
        }

        long estimated = 0;
        return new ValidationResult(issues, union, estimated);
    }

    // ------------------------------------------------------------------ palette

    private void validatePalette(Palette palette, List<ValidationIssue> issues) {
        if (palette == null || palette.entries().isEmpty()) {
            issues.add(ValidationIssue.warning("empty_palette", "$.palette",
                    "No palette entries; ops may only use namespaced block ids"));
            return;
        }
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < palette.entries().size(); i++) {
            Palette.Entry e = palette.entries().get(i);
            String path = "$.palette.entries[" + i + "]";
            if (e.id() == null || e.id().isBlank()) {
                issues.add(ValidationIssue.error("palette_missing_id", path, "Palette entry has no 'id' key"));
                continue;
            }
            if (!seen.add(e.id())) {
                issues.add(ValidationIssue.error("duplicate_palette_key", path,
                        "Duplicate palette key '" + e.id() + "'"));
            }
            if (e.id().contains(":")) {
                issues.add(ValidationIssue.error("palette_key_looks_like_id", path,
                        "Palette key '" + e.id() + "' must not contain ':'; use a short key"));
            }
            validateBlock(e.block(), e.stateOrEmpty(), path, issues);
        }
        palette.alternatives().forEach((key, alts) -> {
            if (!seen.contains(key)) {
                issues.add(ValidationIssue.warning("orphan_alternative", "$.palette.alternatives." + key,
                        "Alternatives declared for unknown palette key '" + key + "'"));
            }
            for (String alt : alts) {
                validateBlock(alt, Map.of(), "$.palette.alternatives." + key, issues);
            }
        });
    }

    // ------------------------------------------------------------------ sections

    private void validateSections(BuildPlan plan, Set<String> paletteKeys, List<ValidationIssue> issues) {
        if (plan.sections().size() > limits.maxSectionCount()) {
            issues.add(ValidationIssue.error("too_many_sections", "$.sections",
                    "Plan has " + plan.sections().size() + " sections; the limit is " + limits.maxSectionCount()));
        }
        Map<String, Section> byId = new java.util.LinkedHashMap<>();
        for (int i = 0; i < plan.sections().size(); i++) {
            Section s = plan.sections().get(i);
            String path = "$.sections[" + i + "]";
            if (s.id() == null || s.id().isBlank()) {
                issues.add(ValidationIssue.error("section_missing_id", path, "Section has no 'id'"));
                continue;
            }
            if (byId.put(s.id(), s) != null) {
                issues.add(ValidationIssue.error("duplicate_section_id", path,
                        "Duplicate section id '" + s.id() + "'"));
            }
            if (s.ops().isEmpty() && (s.generator() == null || s.generator().isBlank())) {
                issues.add(ValidationIssue.warning("section_empty", path + "[" + s.id() + "]",
                        "Section '" + s.id() + "' has neither ops nor a generator"));
            }
            if (s.bounds() == null) {
                issues.add(ValidationIssue.error("section_missing_bounds", path + "[" + s.id() + "].bounds",
                        "Section '" + s.id() + "' must declare bounds so it can be validated and parallelized"));
            }
        }
        // dependency graph: unknown refs + cycles
        for (Section s : plan.sections()) {
            for (String dep : s.dependsOn()) {
                if (!byId.containsKey(dep)) {
                    issues.add(ValidationIssue.error("unknown_dependency",
                            "$.sections[" + s.id() + "].dependsOn",
                            "Section '" + s.id() + "' depends on unknown section '" + dep + "'"));
                }
            }
        }
        detectCycles(plan.sections(), issues);
    }

    private void detectCycles(List<Section> sections, List<ValidationIssue> issues) {
        Map<String, Section> byId = new java.util.LinkedHashMap<>();
        sections.forEach(s -> byId.put(s.id(), s));
        Set<String> done = new HashSet<>();
        Set<String> onStack = new LinkedHashSet<>();
        for (Section s : sections) {
            if (!done.contains(s.id())) {
                visit(s.id(), byId, done, onStack, issues);
            }
        }
    }

    private void visit(String id, Map<String, Section> byId, Set<String> done,
                       Set<String> onStack, List<ValidationIssue> issues) {
        if (done.contains(id)) {
            return;
        }
        if (!onStack.add(id)) {
            issues.add(ValidationIssue.error("section_dependency_cycle", "$.sections[" + id + "]",
                    "Dependency cycle involving section '" + id + "': " + onStack));
            return;
        }
        Section s = byId.get(id);
        if (s != null) {
            for (String dep : s.dependsOn()) {
                if (byId.containsKey(dep)) {
                    visit(dep, byId, done, onStack, issues);
                }
            }
        }
        onStack.remove(id);
        done.add(id);
    }

    // ------------------------------------------------------------------ ops

    private Bounds validateOp(BuildOp op, Set<String> paletteKeys, String path,
                              List<ValidationIssue> issues, int[] opCount, int depth) {
        if (op == null) {
            issues.add(ValidationIssue.error("null_op", path, "Op is null"));
            return null;
        }
        opCount[0]++;
        if (depth > 32) {
            issues.add(ValidationIssue.error("too_deep", path,
                    "Combinator nesting is too deep (max 32)", "flatten the op tree"));
            return null;
        }
        if (!BuildOps.isKnown(BuildOps.tagOf(op))) {
            issues.add(ValidationIssue.error("unknown_op", path,
                    "Unknown op '" + BuildOps.tagOf(op) + "'"));
            return null;
        }
        if (opCount[0] > limits.maxOpCount()) {
            return null;
        }

        switch (op) {
            case BuildOp.Set o -> {
                requirePoint(o.at(), path + ".at", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Fill o -> {
                requireRegion(o.region(), path + ".region", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
                selector(o.replace(), paletteKeys, path + ".replace", issues);
            }
            case BuildOp.HollowBox o -> {
                requireRegion(o.region(), path + ".region", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
                positiveOrNull(o.thickness(), path + ".thickness", issues);
            }
            case BuildOp.Walls o -> {
                requireRegion(o.region(), path + ".region", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
                if (o.thickness() != null) {
                    positive(o.thickness(), path + ".thickness", issues);
                }
                if (o.height() != null) {
                    positive(o.height(), path + ".height", issues);
                }
                if (o.sides() != null) {
                    for (String side : o.sides()) {
                        if (!Set.of("north", "south", "east", "west", "up", "down").contains(side)) {
                            issues.add(ValidationIssue.error("bad_side", path + ".sides",
                                    "Unknown side '" + side + "'"));
                        }
                    }
                }
            }
            case BuildOp.Line o -> {
                requirePoint(o.from(), path + ".from", issues);
                requirePoint(o.to(), path + ".to", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Polyline o -> {
                if (o.points() == null || o.points().size() < 2) {
                    issues.add(ValidationIssue.error("polyline_too_short", path + ".points",
                            "polyline needs at least 2 points"));
                } else {
                    for (int i = 0; i < o.points().size(); i++) {
                        requirePoint(o.points().get(i), path + ".points[" + i + "]", issues);
                    }
                }
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Circle o -> {
                requirePoint(o.center(), path + ".center", issues);
                nonNegative(o.radius(), path + ".radius", issues);
                axis(o.axis(), path + ".axis", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Ring o -> {
                requirePoint(o.center(), path + ".center", issues);
                nonNegative(o.radius(), path + ".radius", issues);
                axis(o.axis(), path + ".axis", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Sphere o -> {
                requirePoint(o.center(), path + ".center", issues);
                nonNegative(o.radius(), path + ".radius", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Ellipsoid o -> {
                requirePoint(o.center(), path + ".center", issues);
                if (o.radii() == null) {
                    issues.add(ValidationIssue.error("missing_radii", path + ".radii",
                            "ellipsoid needs radii {x,y,z}"));
                }
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Cylinder o -> {
                requirePoint(o.center(), path + ".center", issues);
                nonNegative(o.radius(), path + ".radius", issues);
                positive(o.height(), path + ".height", issues);
                axis(o.axis(), path + ".axis", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Cone o -> {
                requirePoint(o.center(), path + ".center", issues);
                nonNegative(o.radius(), path + ".radius", issues);
                positive(o.height(), path + ".height", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Pyramid o -> {
                requireRegion(o.region(), path + ".region", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Dome o -> {
                requirePoint(o.center(), path + ".center", issues);
                nonNegative(o.radius(), path + ".radius", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Torus o -> {
                requirePoint(o.center(), path + ".center", issues);
                positive(o.major(), path + ".major", issues);
                positive(o.minor(), path + ".minor", issues);
                axis(o.axis(), path + ".axis", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Arch o -> {
                requirePoint(o.center(), path + ".center", issues);
                nonNegative(o.radius(), path + ".radius", issues);
                axis(o.axis(), path + ".axis", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Stairs o -> {
                requirePoint(o.from(), path + ".from", issues);
                requirePoint(o.to(), path + ".to", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
                block(o.stepBlock(), paletteKeys, path + ".stepBlock", issues);
            }
            case BuildOp.SpiralStairs o -> {
                requirePoint(o.center(), path + ".center", issues);
                nonNegative(o.radius(), path + ".radius", issues);
                positive(o.height(), path + ".height", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
                block(o.stepBlock(), paletteKeys, path + ".stepBlock", issues);
            }
            case BuildOp.Columns o -> {
                if (o.positions() == null || o.positions().isEmpty()) {
                    issues.add(ValidationIssue.error("missing_positions", path + ".positions",
                            "columns needs at least one position"));
                } else {
                    for (int i = 0; i < o.positions().size(); i++) {
                        requirePoint(o.positions().get(i), path + ".positions[" + i + "]", issues);
                    }
                }
                positive(o.height(), path + ".height", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
                block(o.capital(), paletteKeys, path + ".capital", issues);
                block(o.base(), paletteKeys, path + ".base", issues);
            }
            case BuildOp.Roof o -> {
                if (o.roof() == null) {
                    issues.add(ValidationIssue.error("missing_roof_spec", path + ".roof",
                            "roof op requires a roof spec"));
                } else if (o.roof().type() != null
                        && !Set.of("gable", "hip", "mansard", "shed", "flat", "pyramid", "dome")
                        .contains(o.roof().type())) {
                    issues.add(ValidationIssue.error("bad_roof_type", path + ".roof.type",
                            "Unknown roof type '" + o.roof().type() + "'"));
                }
                requireRegion(o.region(), path + ".region", issues);
                fill(o.block(), paletteKeys, path + ".block", issues);
                block(o.trim(), paletteKeys, path + ".trim", issues);
            }
            case BuildOp.Replace o -> {
                selector(o.selector(), paletteKeys, path + ".selector", issues);
                fill(o.with(), paletteKeys, path + ".with", issues);
                if (o.region() == null && (o.selector() == null || o.selector().region() == null)) {
                    issues.add(ValidationIssue.error("replace_needs_scope", path,
                            "replace needs a region or a selector.region to bound it"));
                }
            }
            case BuildOp.Gradient o -> {
                requireRegion(o.region(), path + ".region", issues);
                requireKeys(o.keys(), paletteKeys, path + ".keys", issues);
                selector(o.replace(), paletteKeys, path + ".replace", issues);
            }
            case BuildOp.Noise o -> {
                requireRegion(o.region(), path + ".region", issues);
                requireKeys(o.keys(), paletteKeys, path + ".keys", issues);
            }
            case BuildOp.WeightedRandom o -> {
                requireRegion(o.region(), path + ".region", issues);
                if (o.entries() == null || o.entries().isEmpty()) {
                    issues.add(ValidationIssue.error("missing_entries", path + ".entries",
                            "weighted_random needs at least one entry"));
                }
            }
            case BuildOp.Repeat o -> {
                positive(o.count(), path + ".count", issues);
                if (o.step() == null) {
                    issues.add(ValidationIssue.error("missing_step", path + ".step",
                            "repeat requires a step vector"));
                }
                if (o.ops() == null || o.ops().isEmpty()) {
                    issues.add(ValidationIssue.error("empty_repeat", path + ".ops",
                            "repeat has no nested ops"));
                }
                if (o.count() > 4096) {
                    issues.add(ValidationIssue.error("repeat_too_large", path + ".count",
                            "repeat count " + o.count() + " is excessive"));
                }
            }
            case BuildOp.Mirror o -> {
                String a = o.axis();
                if (a == null || !Set.of("x", "z").contains(a)) {
                    issues.add(ValidationIssue.error("bad_mirror_axis", path + ".axis",
                            "mirror axis must be x or z"));
                }
                if (o.ops() == null || o.ops().isEmpty()) {
                    issues.add(ValidationIssue.error("empty_mirror", path + ".ops",
                            "mirror has no nested ops"));
                }
            }
            case BuildOp.Rotate o -> {
                if (o.degrees() % 90 != 0) {
                    issues.add(ValidationIssue.error("bad_rotate", path + ".degrees",
                            "rotate must be a multiple of 90, got " + o.degrees()));
                }
            }
            case BuildOp.Stamp o -> {
                if (o.name() == null || o.name().isBlank()) {
                    issues.add(ValidationIssue.error("stamp_missing_name", path + ".name",
                            "stamp requires a registered name"));
                }
                requirePoint(o.at(), path + ".at", issues);
            }
            case BuildOp.Sign o -> {
                requirePoint(o.at(), path + ".at", issues);
                block(o.block(), paletteKeys, path + ".block", issues);
                if (o.lines() != null && o.lines().size() > 4) {
                    issues.add(ValidationIssue.warning("sign_too_many_lines", path + ".lines",
                            "A sign shows at most 4 lines; extra lines are dropped"));
                }
            }
            case BuildOp.Banner o -> requirePoint(o.at(), path + ".at", issues);
            case BuildOp.ItemFrame o -> requirePoint(o.at(), path + ".at", issues);
            case BuildOp.Container o -> {
                requirePoint(o.at(), path + ".at", issues);
                if (o.kind() != null && !Set.of("chest", "trapped_chest", "barrel", "shulker_box", "furnace",
                        "blast_furnace", "smoker", "dispenser", "dropper", "hopper", "lectern", "campfire",
                        "decorated_pot").contains(o.kind())) {
                    issues.add(ValidationIssue.error("bad_container_kind", path + ".kind",
                            "Unsupported container kind '" + o.kind() + "'"));
                }
            }
            case BuildOp.Light o -> {
                requireRegion(o.region(), path + ".region", issues);
                if (o.spacing() != null) {
                    positive(o.spacing(), path + ".spacing", issues);
                }
                block(o.block(), paletteKeys, path + ".block", issues);
            }
            case BuildOp.Terraform o -> {
                requireRegion(o.region(), path + ".region", issues);
                if (o.mode() != null && !Set.of("blend", "flatten", "smooth", "raise", "lower", "carve",
                        "fill", "vegetate").contains(o.mode())) {
                    issues.add(ValidationIssue.error("bad_terraform_mode", path + ".mode",
                            "Unknown terraform mode '" + o.mode() + "'"));
                }
                if (o.layers() != null) {
                    for (int i = 0; i < o.layers().size(); i++) {
                        block(o.layers().get(i), paletteKeys, path + ".layers[" + i + "]", issues);
                    }
                }
            }
            case BuildOp.Erase o -> {
                if (o.region() == null && (o.selector() == null || o.selector().region() == null)) {
                    issues.add(ValidationIssue.error("erase_needs_scope", path,
                            "erase needs a region or selector.region"));
                }
                if (o.region() != null) {
                    requireRegion(o.region(), path + ".region", issues);
                }
                selector(o.selector(), paletteKeys, path + ".selector", issues);
            }
            case BuildOp.Group o -> {
                if (o.ops() == null || o.ops().isEmpty()) {
                    issues.add(ValidationIssue.warning("empty_group", path + ".ops",
                            "group '" + o.name() + "' has no nested ops"));
                }
            }
        }

        // Recurse into combinators to validate nested ops and union their bounds.
        List<BuildOp> children = BuildOps.children(op);
        Bounds union = null;
        for (int i = 0; i < children.size(); i++) {
            Bounds cb = validateOp(children.get(i), paletteKeys, path + "." + BuildOps.tagOf(op)
                    + "[" + i + "]", issues, opCount, depth + 1);
            if (cb != null) {
                union = union == null ? cb : union.include(cb);
            }
        }
        if (op instanceof BuildOp.Repeat r && union != null && r.step() != null) {
            Vec3 last = r.step().mul(Math.max(0, r.count() - 1));
            union = union.include(union.translate(last));
        }
        return union == null ? OpBounds.of(op) : union.include(OpBounds.of(op));
    }

    // ------------------------------------------------------------------ helpers

    private void validateBoundsAgainstLimits(Bounds b, Vec3 anchor, List<ValidationIssue> issues) {
        Vec3 size = b.size();
        if (b.min().y() > b.max().y()) {
            issues.add(ValidationIssue.error("inverted_bounds", "$.bounds",
                    "min.y is above max.y: " + b));
        }
        if (size.y() > limits.maxHeight()) {
            issues.add(ValidationIssue.error("too_tall", "$.bounds",
                    "Plan is " + size.y() + " blocks tall; the limit is " + limits.maxHeight()));
        }
        int dy = anchor == null ? 0 : anchor.y();
        int minY = b.min().y() + dy;
        int maxY = b.max().y() + dy;
        if (minY < limits.worldMinY() || maxY > limits.worldMaxY()) {
            issues.add(ValidationIssue.error("outside_world_height", "$.bounds",
                    "Plan y range " + minY + ".." + maxY + " is outside the world ("
                            + limits.worldMinY() + ".." + limits.worldMaxY() + ")"));
        }
        if (b.volume() > limits.maxVolume()) {
            issues.add(ValidationIssue.error("volume_too_large", "$.bounds",
                    "Plan volume " + b.volume() + " exceeds the limit " + limits.maxVolume()
                            + "; split it into stages"));
        }
    }

    private void requireRegion(Bounds b, String path, List<ValidationIssue> issues) {
        if (b == null) {
            issues.add(ValidationIssue.error("missing_region", path, "region is required"));
            return;
        }
        if (b.min() == null || b.max() == null) {
            issues.add(ValidationIssue.error("bad_region", path, "region needs min and max points"));
            return;
        }
        if (b.min().x() > b.max().x() || b.min().y() > b.max().y() || b.min().z() > b.max().z()) {
            issues.add(ValidationIssue.error("inverted_region", path,
                    "region min must be <= max on every axis: " + b));
        }
        if (b.volume() > limits.maxVolume()) {
            issues.add(ValidationIssue.error("region_too_large", path,
                    "region volume " + b.volume() + " is too large"));
        }
        requirePoint(b.min(), path + ".min", issues);
        requirePoint(b.max(), path + ".max", issues);
    }

    private void requirePoint(Vec3 p, String path, List<ValidationIssue> issues) {
        if (p == null) {
            issues.add(ValidationIssue.error("missing_point", path, "coordinate is required"));
            return;
        }
        long max = Math.max(boundsLimit(), 30_000_000L);
        if (p.maxAbsComponent() > max) {
            issues.add(ValidationIssue.error("coordinate_out_of_range", path,
                    "Coordinate " + p + " is implausibly far from the anchor"));
        }
    }

    private long boundsLimit() {
        Bounds border = limits.worldBorder();
        return border == null ? 0 : border.maxDimension();
    }

    private void positive(int v, String path, List<ValidationIssue> issues) {
        if (v <= 0) {
            issues.add(ValidationIssue.error("not_positive", path, "Value must be > 0, got " + v));
        }
    }

    private void positiveOrNull(Integer v, String path, List<ValidationIssue> issues) {
        if (v != null && v <= 0) {
            issues.add(ValidationIssue.error("not_positive", path, "Value must be > 0, got " + v));
        }
    }

    private void nonNegative(int v, String path, List<ValidationIssue> issues) {
        if (v < 0) {
            issues.add(ValidationIssue.error("negative_value", path, "Value must be >= 0, got " + v));
        }
    }

    private void axis(String axis, String path, List<ValidationIssue> issues) {
        if (axis != null && !Set.of("x", "y", "z").contains(axis)) {
            issues.add(ValidationIssue.error("bad_axis", path, "axis must be x|y|z, got '" + axis + "'"));
        }
    }

    private void requireKeys(List<String> keys, Set<String> paletteKeys, String path, List<ValidationIssue> issues) {
        if (keys == null || keys.size() < 2) {
            issues.add(ValidationIssue.error("too_few_keys", path,
                    "A gradient/noise fill needs at least 2 palette keys"));
            return;
        }
        for (String k : keys) {
            keyOrId(k, paletteKeys, path, issues);
        }
    }

    private void selector(Selector s, Set<String> paletteKeys, String path, List<ValidationIssue> issues) {
        if (s == null) {
            return;
        }
        if (s.blocks() != null) {
            for (String b : s.blocks()) {
                validateBlock(b, Map.of(), path + ".blocks", issues);
            }
        }
        if (s.paletteKey() != null && !paletteKeys.contains(s.paletteKey())) {
            issues.add(ValidationIssue.error("unknown_palette_key", path + ".paletteKey",
                    "Selector references unknown palette key '" + s.paletteKey() + "'"));
        }
        if (s.region() != null) {
            requireRegion(s.region(), path + ".region", issues);
        }
        if (s.facing() != null && !Set.of("north", "south", "east", "west", "up", "down")
                .contains(s.facing())) {
            issues.add(ValidationIssue.error("bad_facing", path + ".facing",
                    "facing must be a compass direction, got '" + s.facing() + "'"));
        }
        if (s.half() != null && !Set.of("top", "bottom").contains(s.half())) {
            issues.add(ValidationIssue.error("bad_half", path + ".half",
                    "half must be top|bottom, got '" + s.half() + "'"));
        }
    }

    private void fill(FillSource src, Set<String> paletteKeys, String path, List<ValidationIssue> issues) {
        if (src == null) {
            issues.add(ValidationIssue.error("missing_block", path, "a block source is required"));
            return;
        }
        if (src.isBlend()) {
            keyOrId(src.from(), paletteKeys, path + ".from", issues);
            return;
        }
        if (src.block() == null) {
            issues.add(ValidationIssue.error("missing_block", path,
                    "provide either a block ref or a 'from' palette group"));
            return;
        }
        if (src.block().isPaletteKey() && !paletteKeys.contains(src.block().block())) {
            issues.add(ValidationIssue.error("unknown_palette_key", path + ".block",
                    "Unknown palette key '" + src.block().block() + "'",
                    "add it to the palette or use a namespaced block id"));
        }
        validateBlock(src.block().block(), src.block().stateOrEmpty(), path + ".block", issues);
    }

    private void block(BlockRef ref, Set<String> paletteKeys, String path, List<ValidationIssue> issues) {
        if (ref == null) {
            return;
        }
        if (ref.isPaletteKey() && !paletteKeys.contains(ref.block())) {
            issues.add(ValidationIssue.error("unknown_palette_key", path,
                    "Unknown palette key '" + ref.block() + "'"));
        }
        validateBlock(ref.block(), ref.stateOrEmpty(), path, issues);
    }

    /** Validate a palette key or a namespaced id. Palette keys are trusted (checked elsewhere). */
    private void keyOrId(String value, Set<String> paletteKeys, String path, List<ValidationIssue> issues) {
        if (value == null || value.isBlank()) {
            issues.add(ValidationIssue.error("missing_key", path, "key is empty"));
            return;
        }
        if (value.contains(":")) {
            validateBlock(value, Map.of(), path, issues);
        } else if (!paletteKeys.contains(value)) {
            issues.add(ValidationIssue.error("unknown_palette_key", path,
                    "Unknown palette key '" + value + "'"));
        }
    }

    private void validateBlock(String id, Map<String, Object> state, String path, List<ValidationIssue> issues) {
        if (id == null || id.isBlank()) {
            return; // handled by the palette-key checks above
        }
        if (!id.contains(":")) {
            return; // palette key, checked by the caller
        }
        String lower = id.toLowerCase();
        if (!catalog.namespaceAllowed(lower)) {
            issues.add(ValidationIssue.error("block_namespace_denied", path,
                    "Blocks from namespace '" + lower.substring(0, lower.indexOf(':')) + "' are not allowed"));
            return;
        }
        if (catalog.isDenied(lower, limits.allowAdminBlocks())) {
            String why = catalog.isAdminOnly(lower)
                    ? "requires admin blocks to be enabled"
                    : "is always blocked";
            issues.add(ValidationIssue.error("block_denied", path,
                    "Block '" + lower + "' " + why));
            return;
        }
        if (!catalog.exists(lower)) {
            issues.add(ValidationIssue.error("unknown_block", path,
                    "Block '" + lower + "' does not exist on this server",
                    "use a block id from the palette or a vanilla 1.21 id"));
            return;
        }
        String stateProblem = catalog.stateProblem(lower, state);
        if (stateProblem != null) {
            issues.add(ValidationIssue.warning("bad_block_state", path,
                    "Block '" + lower + "': " + stateProblem));
        }
    }
}
