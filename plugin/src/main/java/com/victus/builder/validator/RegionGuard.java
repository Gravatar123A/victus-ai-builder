package com.victus.builder.validator;

import com.victus.builder.dsl.Bounds;

/**
 * Protected-region and world-border guard. The plugin supplies a WorldGuard/claims-backed
 * implementation at runtime; {@link #allowAll()} is the offline/no-protection default.
 */
public interface RegionGuard {

    /** True if any part of the absolute box is protected and must not be written. */
    boolean isProtected(Bounds absoluteBox);

    /** True if the whole absolute box is inside the writable world border. */
    boolean isInsideBorder(Bounds absoluteBox);

    static RegionGuard allowAll() {
        return new RegionGuard() {
            @Override
            public boolean isProtected(Bounds absoluteBox) {
                return false;
            }

            @Override
            public boolean isInsideBorder(Bounds absoluteBox) {
                return true;
            }
        };
    }
}
