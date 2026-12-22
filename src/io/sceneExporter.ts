import type { SceneGraph } from '../core/scene/sceneGraph';

/**
 * Import/Export layer interface definitions reserved for Stage 5:
 * glTF 2.0 (.glb primary), Wavefront OBJ, and STL.
 * No UI buttons are exposed in Stage 1.
 */

export type ExportFormat = 'glb' | 'gltf' | 'obj' | 'stl';

export interface SceneExporter {
  readonly format: ExportFormat;
  export(scene: SceneGraph): Promise<Uint8Array>;
}

export interface SceneImporter {
  readonly supportedExtensions: readonly string[];
  import(data: Uint8Array, fileName: string, targetScene: SceneGraph): Promise<void>;
}
