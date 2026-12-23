import { PROJECT_FORMAT_ID, PROJECT_FORMAT_VERSION } from '../appMeta';
import { globalObjectIdGenerator, type EntityId } from '../id';
import { HalfEdgeMesh, type MeshSnapshot } from '../mesh/halfEdge';
import { clonePrimitiveParams, type PrimitiveParams } from '../mesh/primitives';
import { cloneMaterial, type Material } from '../scene/material';
import { SceneGraph } from '../scene/sceneGraph';
import { SceneObject, type SceneObjectKind } from '../scene/sceneObject';

/**
 * Lossless JSON serialization/deserialization for Forma3D (.f3d) projects.
 * Pure core module: no DOM, no fetch, no WebGL.
 */

export interface SerializedTransform {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

export interface SerializedSceneObject {
  id: EntityId;
  name: string;
  primitiveType: SceneObjectKind;
  primitiveParams: PrimitiveParams | null;
  geometryModified: boolean;
  visible: boolean;
  parentId: EntityId | null;
  transform: SerializedTransform;
  material: Material;
  mesh: MeshSnapshot | null;
}

export interface SerializedProject {
  format: typeof PROJECT_FORMAT_ID;
  version: typeof PROJECT_FORMAT_VERSION;
  projectName: string;
  savedAt: string;
  selectedObjectId: EntityId | null;
  objects: SerializedSceneObject[];
}

export interface DeserializeResult {
  ok: true;
  projectName: string;
  savedAt: string;
  selectedObjectId: EntityId | null;
  objectCount: number;
}

export interface DeserializeError {
  ok: false;
  error: string;
}

export function serializeSceneProject(
  scene: SceneGraph,
  options: { projectName: string; selectedObjectId: EntityId | null; savedAt?: string },
): SerializedProject {
  const allObjects = scene.getAllObjects();
  const serialized: SerializedSceneObject[] = allObjects.map((obj) => ({
    id: obj.id,
    name: obj.name,
    primitiveType: obj.primitiveType,
    primitiveParams: clonePrimitiveParams(obj.primitiveParams),
    geometryModified: obj.geometryModified,
    visible: obj.visible,
    parentId: obj.parent && obj.parent.id !== 0 ? obj.parent.id : null,
    transform: {
      position: [obj.transform.position.x, obj.transform.position.y, obj.transform.position.z],
      rotation: [obj.transform.rotation.x, obj.transform.rotation.y, obj.transform.rotation.z],
      scale: [obj.transform.scale.x, obj.transform.scale.y, obj.transform.scale.z],
    },
    material: cloneMaterial(obj.material),
    mesh: obj.mesh ? obj.mesh.captureSnapshot() : null,
  }));

  return {
    format: PROJECT_FORMAT_ID,
    version: PROJECT_FORMAT_VERSION,
    projectName: options.projectName.trim() || 'Новый проект',
    savedAt: options.savedAt ?? new Date().toISOString(),
    selectedObjectId: options.selectedObjectId,
    objects: serialized,
  };
}

export function stringifySceneProject(
  scene: SceneGraph,
  options: { projectName: string; selectedObjectId: EntityId | null; savedAt?: string },
): string {
  return JSON.stringify(serializeSceneProject(scene, options), null, 2);
}

function isVec3Tuple(val: unknown): val is [number, number, number] {
  return (
    Array.isArray(val) &&
    val.length === 3 &&
    typeof val[0] === 'number' &&
    typeof val[1] === 'number' &&
    typeof val[2] === 'number' &&
    Number.isFinite(val[0]) &&
    Number.isFinite(val[1]) &&
    Number.isFinite(val[2])
  );
}

function isValidMeshSnapshot(val: unknown): val is MeshSnapshot {
  if (!val || typeof val !== 'object') return false;
  const s = val as Record<string, unknown>;
  return (
    typeof s.nextId === 'number' &&
    Array.isArray(s.vertices) &&
    Array.isArray(s.edges) &&
    Array.isArray(s.halfEdges) &&
    Array.isArray(s.faces)
  );
}

export function parseProjectJson(jsonText: string): { ok: true; data: SerializedProject } | DeserializeError {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Файл повреждён или не является корректным JSON.' };
  }

  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Неверный формат файла проекта.' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.format !== PROJECT_FORMAT_ID) {
    return { ok: false, error: 'Этот файл не является проектом Форма3D (.f3d).' };
  }
  if (typeof obj.version !== 'number' || obj.version > PROJECT_FORMAT_VERSION) {
    return { ok: false, error: 'Версия файла проекта не поддерживается.' };
  }
  if (!Array.isArray(obj.objects)) {
    return { ok: false, error: 'В файле проекта отсутствует список объектов.' };
  }

  for (let i = 0; i < obj.objects.length; i++) {
    const item = obj.objects[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `Повреждён объект #${i + 1} в файле проекта.` };
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'number' || typeof rec.name !== 'string') {
      return { ok: false, error: `Некорректные поля объекта #${i + 1}.` };
    }
    const tr = rec.transform as Record<string, unknown> | undefined;
    if (!tr || !isVec3Tuple(tr.position) || !isVec3Tuple(tr.rotation) || !isVec3Tuple(tr.scale)) {
      return { ok: false, error: `Некорректная трансформация объекта «${rec.name}».` };
    }
    if (rec.mesh !== null && rec.mesh !== undefined && !isValidMeshSnapshot(rec.mesh)) {
      return { ok: false, error: `Повреждена геометрия объекта «${rec.name}».` };
    }
  }

  return {
    ok: true,
    data: obj as unknown as SerializedProject,
  };
}

function buildSceneObjectFromSerialized(entry: SerializedSceneObject, idOverride?: EntityId): SceneObject {
  const id = idOverride ?? entry.id;
  globalObjectIdGenerator.ensureAbove(id);
  let mesh: HalfEdgeMesh | null = null;
  if (entry.mesh) {
    mesh = new HalfEdgeMesh();
    mesh.restoreSnapshot(entry.mesh);
  }
  const mat: Material = entry.material
    ? {
        id,
        name: typeof entry.material.name === 'string' ? entry.material.name : `Материал ${entry.name}`,
        baseColor: isVec3Tuple(entry.material.baseColor)
          ? [entry.material.baseColor[0], entry.material.baseColor[1], entry.material.baseColor[2]]
          : [0.76, 0.78, 0.82],
        roughness: typeof entry.material.roughness === 'number' ? entry.material.roughness : 0.62,
        metallic: typeof entry.material.metallic === 'number' ? entry.material.metallic : 0.08,
        texturePreset: entry.material.texturePreset ?? 'none',
        textureScale: typeof entry.material.textureScale === 'number' ? entry.material.textureScale : 1.0,
      }
    : cloneMaterial(new SceneObject(id, entry.name, null).material);

  const obj = new SceneObject(
    id,
    entry.name,
    mesh,
    entry.primitiveType,
    mat,
    entry.primitiveParams ? clonePrimitiveParams(entry.primitiveParams) : null,
  );
  obj.geometryModified = Boolean(entry.geometryModified);
  obj.visible = entry.visible !== false;
  obj.transform.setPosition(entry.transform.position[0], entry.transform.position[1], entry.transform.position[2]);
  obj.transform.setRotation(entry.transform.rotation[0], entry.transform.rotation[1], entry.transform.rotation[2]);
  obj.transform.setScale(entry.transform.scale[0], entry.transform.scale[1], entry.transform.scale[2]);
  return obj;
}

/**
 * Replaces the contents of targetScene with the serialized project.
 */
export function deserializeSceneProject(
  jsonText: string,
  targetScene: SceneGraph,
): DeserializeResult | DeserializeError {
  const parsed = parseProjectJson(jsonText);
  if (!parsed.ok) return parsed;
  const { data } = parsed;

  targetScene.clear();

  const createdById = new Map<EntityId, SceneObject>();
  for (const entry of data.objects) {
    createdById.set(entry.id, buildSceneObjectFromSerialized(entry));
  }

  // First attach root-level nodes, then children so parents are registered before children.
  const added = new Set<EntityId>();
  const attach = (entry: SerializedSceneObject): void => {
    if (added.has(entry.id)) return;
    if (entry.parentId !== null && createdById.has(entry.parentId)) {
      const parentEntry = data.objects.find((o) => o.id === entry.parentId);
      if (parentEntry && !added.has(parentEntry.id)) {
        attach(parentEntry);
      }
    }
    const obj = createdById.get(entry.id);
    if (!obj) return;
    const validParentId =
      entry.parentId !== null && added.has(entry.parentId) ? entry.parentId : null;
    targetScene.addObject(obj, validParentId);
    added.add(entry.id);
  };

  for (const entry of data.objects) {
    attach(entry);
  }
  targetScene.updateWorldMatrices();

  const selectedObjectId =
    data.selectedObjectId !== null && createdById.has(data.selectedObjectId)
      ? data.selectedObjectId
      : data.objects.length > 0
        ? data.objects[data.objects.length - 1].id
        : null;

  return {
    ok: true,
    projectName: typeof data.projectName === 'string' && data.projectName.trim() ? data.projectName.trim() : 'Проект',
    savedAt: typeof data.savedAt === 'string' ? data.savedAt : new Date().toISOString(),
    selectedObjectId,
    objectCount: data.objects.length,
  };
}

/**
 * Merges objects from a .f3d project into targetScene with freshly allocated EntityIds
 * so existing objects are never overwritten.
 */
export function mergeProjectIntoScene(
  jsonText: string,
  targetScene: SceneGraph,
): { ok: true; rootObjects: SceneObject[] } | DeserializeError {
  const parsed = parseProjectJson(jsonText);
  if (!parsed.ok) return parsed;
  const { data } = parsed;

  const idMap = new Map<EntityId, EntityId>();
  const objByNewId = new Map<EntityId, SceneObject>();
  for (const entry of data.objects) {
    const newId = globalObjectIdGenerator.next();
    idMap.set(entry.id, newId);
    objByNewId.set(newId, buildSceneObjectFromSerialized(entry, newId));
  }

  const rootObjects: SceneObject[] = [];
  for (const entry of data.objects) {
    const newId = idMap.get(entry.id)!;
    const obj = objByNewId.get(newId)!;
    const mappedParentId = entry.parentId !== null ? idMap.get(entry.parentId) ?? null : null;
    if (mappedParentId !== null && objByNewId.has(mappedParentId)) {
      objByNewId.get(mappedParentId)!.addChild(obj);
    } else {
      rootObjects.push(obj);
    }
  }

  return { ok: true, rootObjects };
}
