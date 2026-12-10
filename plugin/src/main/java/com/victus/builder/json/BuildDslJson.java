package com.victus.builder.json;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonDeserializationContext;
import com.google.gson.JsonDeserializer;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonSerializationContext;
import com.google.gson.JsonSerializer;
import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.BuildOps;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.dsl.FillSource;

import java.lang.reflect.Type;
import java.time.Instant;
import java.time.format.DateTimeFormatter;

/**
 * Gson configuration for the Build DSL. Handles the two polymorphic spots in the schema
 * ({@code BuildOp} by its {@code op} tag, {@code FillSource} by the presence of {@code from}) and
 * {@link Instant} ISO-8601 timestamps.
 */
public final class BuildDslJson {

    private static final Gson GSON = new GsonBuilder()
            .registerTypeAdapter(BuildOp.class, new BuildOpAdapter())
            .registerTypeAdapter(FillSource.class, new FillSourceAdapter())
            .registerTypeAdapter(Instant.class, new InstantAdapter())
            .disableHtmlEscaping()
            .create();

    private static final Gson PRETTY = GSON.newBuilder().setPrettyPrinting().create();

    private BuildDslJson() {
    }

    public static Gson gson() {
        return GSON;
    }

    public static BuildPlan parsePlan(String json) {
        if (json == null || json.isBlank()) {
            throw new BuildDslException("Plan JSON is empty (DeepSeek JSON mode can return blank content; retry)");
        }
        try {
            BuildPlan plan = GSON.fromJson(json, BuildPlan.class);
            if (plan == null) {
                throw new BuildDslException("Plan JSON deserialized to null");
            }
            return plan;
        } catch (JsonParseException e) {
            throw new BuildDslException("Invalid plan JSON: " + e.getMessage(), e);
        }
    }

    public static BuildOp parseOp(String json) {
        return GSON.fromJson(json, BuildOp.class);
    }

    public static String write(Object value) {
        return GSON.toJson(value);
    }

    public static String writePretty(Object value) {
        return PRETTY.toJson(value);
    }

    // ------------------------------------------------------------------ adapters

    static final class BuildOpAdapter implements JsonDeserializer<BuildOp>, JsonSerializer<BuildOp> {

        @Override
        public BuildOp deserialize(JsonElement json, Type type, JsonDeserializationContext ctx) {
            if (!json.isJsonObject()) {
                throw new JsonParseException("BuildOp must be a JSON object, got " + json.getClass().getSimpleName());
            }
            JsonObject obj = json.getAsJsonObject();
            JsonElement tagEl = obj.get("op");
            if (tagEl == null || tagEl.isJsonNull()) {
                throw new JsonParseException("BuildOp is missing the required 'op' tag");
            }
            String tag = tagEl.getAsString();
            Class<? extends BuildOp> cls = BuildOps.typeFor(tag);
            if (cls == null) {
                throw new JsonParseException("Unknown op '" + tag + "'. Known ops: " + BuildOps.knownTags());
            }
            return ctx.deserialize(obj, cls);
        }

        @Override
        public JsonElement serialize(BuildOp src, Type type, JsonSerializationContext ctx) {
            JsonElement el = ctx.serialize(src, src.getClass());
            JsonObject obj = el.getAsJsonObject();
            obj.addProperty("op", BuildOps.tagOf(src));
            return obj;
        }
    }

    static final class FillSourceAdapter implements JsonDeserializer<FillSource>, JsonSerializer<FillSource> {

        @Override
        public FillSource deserialize(JsonElement json, Type type, JsonDeserializationContext ctx) {
            if (json.isJsonPrimitive()) {
                return FillSource.of(json.getAsString());
            }
            JsonObject obj = json.getAsJsonObject();
            if (obj.has("from")) {
                return new FillSource(
                        null,
                        obj.get("from").getAsString(),
                        obj.has("mode") ? obj.get("mode").getAsString() : null,
                        obj.has("seed") ? obj.get("seed").getAsInt() : null,
                        obj.has("scale") ? obj.get("scale").getAsDouble() : null);
            }
            return FillSource.of((BlockRef) ctx.deserialize(obj, BlockRef.class));
        }

        @Override
        public JsonElement serialize(FillSource src, Type type, JsonSerializationContext ctx) {
            JsonObject obj = new JsonObject();
            if (src.block() != null) {
                return ctx.serialize(src.block(), BlockRef.class);
            }
            obj.addProperty("from", src.from());
            if (src.mode() != null) {
                obj.addProperty("mode", src.mode());
            }
            if (src.seed() != null) {
                obj.addProperty("seed", src.seed());
            }
            if (src.scale() != null) {
                obj.addProperty("scale", src.scale());
            }
            return obj;
        }
    }

    static final class InstantAdapter implements JsonDeserializer<Instant>, JsonSerializer<Instant> {

        @Override
        public Instant deserialize(JsonElement json, Type type, JsonDeserializationContext ctx) {
            if (json == null || json.isJsonNull()) {
                return null;
            }
            try {
                return Instant.parse(json.getAsString());
            } catch (RuntimeException e) {
                throw new JsonParseException("Invalid ISO-8601 instant: " + json.getAsString(), e);
            }
        }

        @Override
        public JsonElement serialize(Instant src, Type type, JsonSerializationContext ctx) {
            return src == null ? null
                    : new com.google.gson.JsonPrimitive(DateTimeFormatter.ISO_INSTANT.format(src));
        }
    }
}
