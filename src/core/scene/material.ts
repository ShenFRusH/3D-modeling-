import type { EntityId } from '../id';

/**
 * Physically-inspired material data structure with procedural texture presets
 * (ready for Stage 6 external image textures & UV unwrapping).
 */

export type TexturePreset = 'none' | 'checker' | 'grid' | 'stone' | 'wood' | 'metal';

export interface TexturePresetInfo {
  id: TexturePreset;
  labelRu: string;
  shaderType: number;
}

export const TEXTURE_PRESETS: readonly TexturePresetInfo[] = [
  { id: 'none', labelRu: 'Без текстуры', shaderType: 0 },
  { id: 'checker', labelRu: 'Шахматка', shaderType: 1 },
  { id: 'grid', labelRu: 'Сетка', shaderType: 2 },
  { id: 'stone', labelRu: 'Камень', shaderType: 3 },
  { id: 'wood', labelRu: 'Дерево', shaderType: 4 },
  { id: 'metal', labelRu: 'Металл', shaderType: 5 },
] as const;

export function getTextureShaderType(preset: TexturePreset): number {
  const found = TEXTURE_PRESETS.find((t) => t.id === preset);
  return found ? found.shaderType : 0;
}

export function getTextureLabelRu(preset: TexturePreset): string {
  const found = TEXTURE_PRESETS.find((t) => t.id === preset);
  return found ? found.labelRu : 'Без текстуры';
}

export interface Material {
  readonly id: EntityId;
  name: string;
  baseColor: [number, number, number]; // sRGB 0..1 RGB
  roughness: number; // 0..1
  metallic: number; // 0..1
  texturePreset: TexturePreset;
  textureScale: number; // world/local repeat scale
}

export function createDefaultMaterial(
  id: EntityId,
  name = 'Материал по умолчанию',
  baseColor: [number, number, number] = [0.76, 0.78, 0.82],
  options?: {
    roughness?: number;
    metallic?: number;
    texturePreset?: TexturePreset;
    textureScale?: number;
  },
): Material {
  return {
    id,
    name,
    baseColor: [...baseColor],
    roughness: options?.roughness ?? 0.62,
    metallic: options?.metallic ?? 0.08,
    texturePreset: options?.texturePreset ?? 'none',
    textureScale: options?.textureScale ?? 1.0,
  };
}

export function cloneMaterial(mat: Material): Material {
  return {
    id: mat.id,
    name: mat.name,
    baseColor: [mat.baseColor[0], mat.baseColor[1], mat.baseColor[2]],
    roughness: mat.roughness,
    metallic: mat.metallic,
    texturePreset: mat.texturePreset,
    textureScale: mat.textureScale,
  };
}
