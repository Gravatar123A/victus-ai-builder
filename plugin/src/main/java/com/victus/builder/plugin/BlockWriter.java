package com.victus.builder.plugin;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.schem.BlockStateString;
import org.bukkit.Bukkit;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.data.BlockData;

/**
 * Applies a {@link BlockRef} to a live world. Block-state strings produced by the core are parsed by
 * {@code Bukkit.createBlockData} so stairs/slabs/fences keep their facing and shape. Physics is
 * suppressed: the placer owns ordering and lighting is handled separately.
 */
public final class BlockWriter {

    private BlockWriter() {
    }

    /** Write a block, returning the {@link BlockRef} that was there before (for undo), or null. */
    public static BlockRef write(World world, int x, int y, int z, BlockRef ref) {
        if (y < world.getMinHeight() || y >= world.getMaxHeight()) {
            return null;
        }
        Block block = world.getBlockAt(x, y, z);
        BlockRef before = BlockStateString.parse(block.getBlockData().getAsString());
        if (ref == null || ref.block() == null) {
            block.setType(org.bukkit.Material.AIR, false);
            return before;
        }
        String spec = BlockStateString.format(ref);
        try {
            BlockData data = Bukkit.createBlockData(spec);
            block.setBlockData(data, false);
        } catch (IllegalArgumentException badState) {
            // Unknown state/id: fall back to the base material so we never abort a job mid-placement.
            org.bukkit.Material material = org.bukkit.Material.matchMaterial(stripState(ref.block()));
            if (material != null) {
                block.setType(material, false);
            }
        }
        return before;
    }

    private static String stripState(String id) {
        if (id == null) {
            return "minecraft:air";
        }
        int bracket = id.indexOf('[');
        return bracket < 0 ? id : id.substring(0, bracket);
    }
}
