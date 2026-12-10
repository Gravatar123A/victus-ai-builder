/**
 * A tiny, offline approximation of Minecraft block colours so the voxel preview reads at a glance.
 * Keyed by the bare block name (the part after `:`); unknown blocks fall back to a stable hash hue.
 * This is presentation only — never used for anything authoritative.
 */

const NAMED: Record<string, string> = {
  // stone family
  stone: '#7d7d7d', cobblestone: '#767676', stone_bricks: '#7a7a72', deepslate: '#4a4a4d',
  deepslate_bricks: '#46464a', cobbled_deepslate: '#4c4c50', granite: '#9a6b57',
  andesite: '#8a8a8a', diorite: '#cfcfcf', tuff: '#6b6b65', calcite: '#e3e0d5',
  // dirt / grass / sand
  dirt: '#79553a', coarse_dirt: '#775335', grass_block: '#5d9c3f', podzol: '#5a3f1f',
  sand: '#dbc98b', red_sand: '#bf6a2b', gravel: '#84817d', clay: '#a4a8b8',
  sandstone: '#d8cd9c', smooth_sandstone: '#dbd2a4', red_sandstone: '#b86236',
  // wood
  oak_planks: '#b08a52', oak_log: '#6b5333', stripped_oak_log: '#bd9a63',
  spruce_planks: '#7a5a34', spruce_log: '#3f2f1c', birch_planks: '#d7cb92',
  birch_log: '#d7d1bf', jungle_planks: '#ac8158', acacia_planks: '#b1683c',
  dark_oak_planks: '#4b3218', dark_oak_log: '#3b2814', mangrove_planks: '#7a3a2c',
  cherry_planks: '#e3b6b0', crimson_planks: '#6d3550', warped_planks: '#2f6a68',
  bamboo_planks: '#c2b24a',
  // leaves
  oak_leaves: '#4c7a2f', spruce_leaves: '#33502a', birch_leaves: '#6d8f47',
  dark_oak_leaves: '#3c5c28', jungle_leaves: '#3f7a24', acacia_leaves: '#5c8b35',
  // roofing / decoration
  bricks: '#8b4a3b', nether_bricks: '#2f1c23', red_nether_bricks: '#451f24',
  quartz_block: '#eae6df', smooth_quartz: '#ece8e1', prismarine: '#5f9a8b',
  dark_prismarine: '#345c4d', sea_lantern: '#cfe6df', glass: '#cfe4ea',
  glass_pane: '#cfe4ea', tinted_glass: '#3a3d42', white_wool: '#eaecec',
  black_wool: '#232428', red_wool: '#a02722', blue_wool: '#35399d', green_wool: '#3b5122',
  yellow_wool: '#f0c33c', purple_wool: '#7b2fb0', orange_wool: '#e8762d',
  white_concrete: '#cfd5d6', gray_concrete: '#36393d', black_concrete: '#080a0d',
  // metal / ore
  iron_block: '#d8d8d8', gold_block: '#f7d94a', copper_block: '#c06d48',
  diamond_block: '#5ce0d8', emerald_block: '#2edb74', netherite_block: '#3a3336',
  // liquids / misc
  water: '#3f5fd0', lava: '#e3660f', obsidian: '#1a1224', crying_obsidian: '#341a56',
  amethyst_block: '#8a63c9', glowstone: '#f3c96b', lantern: '#e6a94b', torch: '#e2a94a',
  snow_block: '#f4f9ff', ice: '#9cc4ea', packed_ice: '#8fb6e0', blue_ice: '#74a7e8',
  mossy_cobblestone: '#5c6f4a', mossy_stone_bricks: '#5f6f4d', mud: '#3c3a40',
  bookshelf: '#9c7f52', crafting_table: '#7a5a34', barrel: '#8a6539', chest: '#9b6f3f',
  hay_block: '#c8a533', pumpkin: '#c57621', melon: '#6f9a2f',
};

const CACHE = new Map<string, string>();

export function blockColor(idOrKey: string): string {
  const bare = idOrKey.includes(':') ? idOrKey.slice(idOrKey.indexOf(':') + 1) : idOrKey;
  const named = NAMED[bare];
  if (named) return named;
  const cached = CACHE.get(bare);
  if (cached) return cached;
  // Deterministic hue from a simple string hash so a palette looks stable between renders.
  let h = 0;
  for (let i = 0; i < bare.length; i++) h = (h * 31 + bare.charCodeAt(i)) >>> 0;
  const color = `hsl(${h % 360} 42% 58%)`;
  CACHE.set(bare, color);
  return color;
}

/** A "flat" swatch for the palette chips (matches blockColor). */
export function blockSwatch(idOrKey: string): string {
  return blockColor(idOrKey);
}
