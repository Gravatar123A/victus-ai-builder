package com.victus.builder.dsl;

/**
 * Roof specification used by the {@code roof} op and the roof generators.
 */
public record RoofSpec(
        String type,
        Vec3 size,
        Integer overhang,
        Integer thickness,
        String ridgeAxis,
        Double pitch,
        Boolean trims) {

    public String typeOr(String fallback) {
        return type == null ? fallback : type;
    }

    public int overhangOr(int fallback) {
        return overhang == null ? fallback : overhang;
    }

    public int thicknessOr(int fallback) {
        return thickness == null ? fallback : thickness;
    }

    public String ridgeAxisOr(String fallback) {
        return ridgeAxis == null ? fallback : ridgeAxis;
    }

    public double pitchOr(double fallback) {
        return pitch == null ? fallback : pitch;
    }

    public boolean trimsOr(boolean fallback) {
        return trims == null ? fallback : trims;
    }
}
