package com.victus.builder.plugin;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.exec.WorldView;
import com.victus.builder.schem.BlockStateString;
import org.bukkit.World;
import org.bukkit.block.Block;

/**
 * Paper implementation of the Paper-free {@link WorldView} the executor core reads through. Only the
 * region-owning thread may touch a world, so callers must confine use to the server thread (or the
 * owning region thread on Folia).
 */
public final class PaperWorldView implements WorldView {

    private final World world;

    public PaperWorldView(World world) {
        this.world = world;
    }

    public World world() {
        return world;
    }

    @Override
    public boolean isLoaded(int x, int z) {
        return world.isChunkLoaded(x >> 4, z >> 4);
    }

    @Override
    public String blockIdAt(int x, int y, int z) {
        if (y < minY() || y >= maxY() || !isLoaded(x, z)) {
            return null;
        }
        Block block = world.getBlockAt(x, y, z);
        return block.getType().getKey().toString();
    }

    @Override
    public BlockRef refAt(int x, int y, int z) {
        if (y < minY() || y >= maxY() || !isLoaded(x, z)) {
            return null;
        }
        // getAsString() yields exactly the "id[state=value,...]" form the schematic codec parses.
        return BlockStateString.parse(world.getBlockAt(x, y, z).getBlockData().getAsString());
    }

    @Override
    public int minY() {
        return world.getMinHeight();
    }

    @Override
    public int maxY() {
        return world.getMaxHeight() - 1;
    }
}
