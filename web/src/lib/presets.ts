import type { PaletteEntry } from '../api/types';

/**
 * Style presets the UI offers in the Style editor and on the Build tab. These are *suggestions*:
 * the planner is free to deviate, but seeding the prompt with a style + palette gives steadier
 * results. Block ids are bare names; the compiler namespaces them.
 */
export interface StylePreset {
  id: string;
  name: string;
  style: string;
  description: string;
  /** A ready-to-use prompt fragment. */
  prompt: string;
  palette: PaletteEntry[];
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'medieval',
    name: 'Medieval',
    style: 'medieval',
    description: 'Oak and stone cottages, thatched or shingled roofs, small windows.',
    prompt: 'in a medieval village style with timber-framed walls and a steep roof',
    palette: [
      { id: 'wall', block: 'minecraft:oak_planks' },
      { id: 'beam', block: 'minecraft:dark_oak_log' },
      { id: 'roof', block: 'minecraft:dark_oak_planks' },
      { id: 'stone', block: 'minecraft:cobblestone' },
      { id: 'glass', block: 'minecraft:glass_pane' },
    ],
  },
  {
    id: 'gothic',
    name: 'Gothic',
    style: 'gothic',
    description: 'Tall spires, flying buttresses, stone tracery and stained glass.',
    prompt: 'in a gothic cathedral style with tall spires, pointed arches and flying buttresses',
    palette: [
      { id: 'stone', block: 'minecraft:stone_bricks' },
      { id: 'trim', block: 'minecraft:chiseled_stone_bricks' },
      { id: 'roof', block: 'minecraft:deepslate_bricks' },
      { id: 'glass', block: 'minecraft:glass_pane' },
      { id: 'gold', block: 'minecraft:gold_block' },
    ],
  },
  {
    id: 'rustic',
    name: 'Rustic',
    style: 'rustic',
    description: 'Weathered wood, cobble footings, hay and lantern light.',
    prompt: 'in a rustic cottage style with weathered wood, cobblestone footings and lantern light',
    palette: [
      { id: 'wall', block: 'minecraft:spruce_planks' },
      { id: 'beam', block: 'minecraft:stripped_spruce_log' },
      { id: 'roof', block: 'minecraft:spruce_planks' },
      { id: 'base', block: 'minecraft:cobblestone' },
      { id: 'light', block: 'minecraft:lantern' },
    ],
  },
  {
    id: 'modern',
    name: 'Modern',
    style: 'modern',
    description: 'Smooth concrete, clean lines, big glass and flat roofs.',
    prompt: 'in a modern minimalist style with smooth concrete, large glass panels and flat roofs',
    palette: [
      { id: 'wall', block: 'minecraft:white_concrete' },
      { id: 'accent', block: 'minecraft:gray_concrete' },
      { id: 'glass', block: 'minecraft:glass' },
      { id: 'floor', block: 'minecraft:smooth_quartz' },
      { id: 'trim', block: 'minecraft:iron_block' },
    ],
  },
  {
    id: 'futuristic',
    name: 'Futuristic',
    style: 'futuristic',
    description: 'Prismarine shells, glowing sea lanterns, glass domes.',
    prompt: 'in a futuristic sci-fi style with prismarine shells, glowing panels and glass domes',
    palette: [
      { id: 'shell', block: 'minecraft:prismarine' },
      { id: 'dark', block: 'minecraft:dark_prismarine' },
      { id: 'glow', block: 'minecraft:sea_lantern' },
      { id: 'glass', block: 'minecraft:glass' },
      { id: 'trim', block: 'minecraft:cyan_concrete' },
    ],
  },
  {
    id: 'nether',
    name: 'Nether',
    style: 'nether',
    description: 'Blackstone, crimson wood, lava channels and glowstone.',
    prompt: 'in a nether fortress style with blackstone walls, crimson wood and lava channels',
    palette: [
      { id: 'wall', block: 'minecraft:blackstone' },
      { id: 'trim', block: 'minecraft:polished_blackstone_bricks' },
      { id: 'wood', block: 'minecraft:crimson_planks' },
      { id: 'lava', block: 'minecraft:lava' },
      { id: 'glow', block: 'minecraft:glowstone' },
    ],
  },
  {
    id: 'japanese',
    name: 'Japanese',
    style: 'japanese',
    description: 'Dark wood frames, paper-white walls, wide tiled roofs.',
    prompt: 'in a traditional Japanese style with dark wood frames, white walls and wide tiled roofs',
    palette: [
      { id: 'wall', block: 'minecraft:white_concrete' },
      { id: 'frame', block: 'minecraft:dark_oak_log' },
      { id: 'roof', block: 'minecraft:deepslate_tiles' },
      { id: 'floor', block: 'minecraft:stripped_bamboo_block' },
      { id: 'light', block: 'minecraft:lantern' },
    ],
  },
];

export function presetById(id: string): StylePreset | undefined {
  return STYLE_PRESETS.find((p) => p.id === id);
}

/** Compose a prompt that leans on a preset without boxing the model in. */
export function withStyle(prompt: string, preset: StylePreset): string {
  const base = prompt.trim().replace(/\s+/g, ' ');
  if (!base) return `a structure ${preset.prompt}`;
  return `${base} ${preset.prompt}`;
}
