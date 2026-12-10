package com.victus.builder.json;

import com.victus.builder.scan.RegionScan;

/**
 * JSON codec for {@link RegionScan}. The compact scan is the payload the plugin puts on the wire
 * (inside {@code region.result} and {@code job.result}); the gateway parses it with its own
 * TypeScript mirror. It shares the Build DSL's Gson instance so record shapes stay consistent.
 */
public final class RegionScanJson {

    private RegionScanJson() {
    }

    public static String write(RegionScan scan) {
        return BuildDslJson.write(scan);
    }

    public static RegionScan read(String json) {
        if (json == null || json.isBlank()) {
            throw new BuildDslException("Region scan JSON is empty");
        }
        RegionScan scan = BuildDslJson.gson().fromJson(json, RegionScan.class);
        if (scan == null) {
            throw new BuildDslException("Region scan JSON deserialized to null");
        }
        return scan;
    }
}
