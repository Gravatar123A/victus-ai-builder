package com.victus.builder.dsl;

import java.util.List;
import java.util.Map;

/**
 * The shared style contract handed to every section builder so independently generated pieces agree
 * on dimensions, palette and key reference points.
 */
public record StyleBible(
        String style,
        Integer unit,
        Integer wallHeight,
        Integer floorHeight,
        Double roofPitch,
        Map<String, Integer> modules,
        Map<String, Vec3> keyCoordinates,
        List<String> notes) {

    public StyleBible {
        modules = modules == null ? Map.of() : Map.copyOf(modules);
        keyCoordinates = keyCoordinates == null ? Map.of() : Map.copyOf(keyCoordinates);
        notes = notes == null ? List.of() : List.copyOf(notes);
    }

    public int unitOr(int fallback) {
        return unit == null ? fallback : unit;
    }

    public int wallHeightOr(int fallback) {
        return wallHeight == null ? fallback : wallHeight;
    }

    public int floorHeightOr(int fallback) {
        return floorHeight == null ? fallback : floorHeight;
    }

    public int module(String key, int fallback) {
        Integer v = modules.get(key);
        return v == null ? fallback : v;
    }

    public Vec3 key(String name) {
        return keyCoordinates.get(name);
    }
}
