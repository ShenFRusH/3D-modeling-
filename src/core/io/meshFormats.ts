import { mat4TransformPoint, type Mat4 } from '../math/mat4';
import { HalfEdgeMesh } from '../mesh/halfEdge';
import type { SceneGraph } from '../scene/sceneGraph';
import type { SceneObject } from '../scene/sceneObject';

/**
 * Pure mesh export/import codecs (OBJ, binary/ASCII STL, self-contained glTF 2.0).
 * No DOM, no Blob, no WebGL — safe for unit tests in node:test.
 */

export interface ImportedMeshPart {
  name: string;
  mesh: HalfEdgeMesh;
}

function transformPoint(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  const out = { x: 0, y: 0, z: 0 };
  mat4TransformPoint(out, m, { x, y, z });
  return [out.x, out.y, out.z];
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 1e6) / 1e6;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function collectExportableObjects(scene: SceneGraph): SceneObject[] {
  scene.updateWorldMatrices();
  return scene.getAllObjects().filter((o) => !o.isGroup && o.mesh !== null && o.isEffectivelyVisible());
}

/**
 * Exports all visible mesh objects in world space to Wavefront OBJ format.
 */
export function exportSceneToObj(scene: SceneGraph): string {
  const objects = collectExportableObjects(scene);
  const lines: string[] = [
    '# Forma3D OBJ Export',
    `# Objects: ${objects.length}`,
  ];

  let vertexOffset = 1;
  for (const obj of objects) {
    const mesh = obj.getEvaluatedMesh();
    if (!mesh || mesh.vertexCount === 0 || mesh.faceCount === 0) continue;

    const safeName = obj.name.replace(/\s+/g, '_') || `Object_${obj.id}`;
    lines.push('', `o ${safeName}`);

    const indexMap = new Map<number, number>();
    let localIndex = 0;
    for (const v of mesh.vertices.values()) {
      const [wx, wy, wz] = transformPoint(obj.transform.worldMatrix, v.x, v.y, v.z);
      lines.push(`v ${fmt(wx)} ${fmt(wy)} ${fmt(wz)}`);
      indexMap.set(v.id, vertexOffset + localIndex);
      localIndex++;
    }

    for (const face of mesh.faces.values()) {
      const vIds = mesh.getFaceVertexIds(face.id);
      if (vIds.length < 3) continue;
      const mapped = vIds.map((id) => indexMap.get(id)).filter((id): id is number => id !== undefined);
      if (mapped.length >= 3) {
        lines.push(`f ${mapped.join(' ')}`);
      }
    }

    vertexOffset += localIndex;
  }

  return lines.join('\n') + '\n';
}

/**
 * Exports all visible mesh objects in world space to Binary STL format.
 */
export function exportSceneToStlBinary(scene: SceneGraph): Uint8Array {
  const objects = collectExportableObjects(scene);
  const triangles: Array<[number, number, number, number, number, number, number, number, number]> = [];

  for (const obj of objects) {
    const mesh = obj.getEvaluatedMesh();
    if (!mesh) continue;
    const rd = obj.getRenderData();
    if (!rd) continue;

    const verts = rd.vertices;
    const idx = rd.triangleIndices;
    const wm = obj.transform.worldMatrix;
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const i0 = idx[i] * 6;
      const i1 = idx[i + 1] * 6;
      const i2 = idx[i + 2] * 6;
      const p0 = transformPoint(wm, verts[i0], verts[i0 + 1], verts[i0 + 2]);
      const p1 = transformPoint(wm, verts[i1], verts[i1 + 1], verts[i1 + 2]);
      const p2 = transformPoint(wm, verts[i2], verts[i2 + 1], verts[i2 + 2]);
      triangles.push([p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]]);
    }
  }

  const buffer = new ArrayBuffer(84 + triangles.length * 50);
  const view = new DataView(buffer);
  const header = 'Forma3D Binary STL Export';
  for (let i = 0; i < header.length && i < 80; i++) {
    view.setUint8(i, header.charCodeAt(i));
  }
  view.setUint32(80, triangles.length, true);

  let offset = 84;
  for (const tri of triangles) {
    const ax = tri[3] - tri[0];
    const ay = tri[4] - tri[1];
    const az = tri[5] - tri[2];
    const bx = tri[6] - tri[0];
    const by = tri[7] - tri[1];
    const bz = tri[8] - tri[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      nx /= len;
      ny /= len;
      nz /= len;
    } else {
      nx = 0;
      ny = 0;
      nz = 0;
    }

    view.setFloat32(offset, nx, true); offset += 4;
    view.setFloat32(offset, ny, true); offset += 4;
    view.setFloat32(offset, nz, true); offset += 4;
    for (let k = 0; k < 9; k++) {
      view.setFloat32(offset, tri[k], true);
      offset += 4;
    }
    view.setUint16(offset, 0, true); offset += 2;
  }

  return new Uint8Array(buffer);
}

function bytesToBase64(bytes: Uint8Array): string {
  const btoaFn = (globalThis as { btoa?: (s: string) => string }).btoa;
  if (typeof btoaFn === 'function') {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoaFn(binary);
  }
  const BufferCtor = (globalThis as { Buffer?: { from(b: Uint8Array): { toString(enc: string): string } } }).Buffer;
  if (BufferCtor) {
    return BufferCtor.from(bytes).toString('base64');
  }
  throw new Error('Base64 encoding is not supported in this runtime.');
}

/**
 * Exports all visible mesh objects in world space to a self-contained glTF 2.0 JSON string.
 */
export function exportSceneToGltf(scene: SceneGraph): string {
  const objects = collectExportableObjects(scene);
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;

  const bufferViews: Array<Record<string, unknown>> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const materials: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];
  const rootNodeIndices: number[] = [];

  const appendBytes = (data: Uint8Array, target?: number): number => {
    // Pad to 4-byte boundary as required by glTF 2.0 spec.
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad > 0) {
      chunks.push(new Uint8Array(pad));
      byteOffset += pad;
    }
    const viewIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: data.byteLength,
      ...(target !== undefined ? { target } : {}),
    });
    chunks.push(data);
    byteOffset += data.byteLength;
    return viewIndex;
  };

  for (const obj of objects) {
    const mesh = obj.getEvaluatedMesh();
    if (!mesh) continue;
    const rd = obj.getRenderData();
    if (!rd || rd.triangleIndices.length === 0) continue;

    const verts = rd.vertices;
    const vertCount = verts.length / 6;
    const worldPos = new Float32Array(vertCount * 3);
    const worldNorm = new Float32Array(vertCount * 3);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];

    const wm = obj.transform.worldMatrix;
    for (let i = 0; i < vertCount; i++) {
      const src = i * 6;
      const dst = i * 3;
      const [wx, wy, wz] = transformPoint(wm, verts[src], verts[src + 1], verts[src + 2]);
      worldPos[dst] = wx;
      worldPos[dst + 1] = wy;
      worldPos[dst + 2] = wz;
      min[0] = Math.min(min[0], wx);
      min[1] = Math.min(min[1], wy);
      min[2] = Math.min(min[2], wz);
      max[0] = Math.max(max[0], wx);
      max[1] = Math.max(max[1], wy);
      max[2] = Math.max(max[2], wz);

      // Upper 3x3 directional transform for normals.
      const nx = verts[src + 3];
      const ny = verts[src + 4];
      const nz = verts[src + 5];
      let tnx = wm[0] * nx + wm[4] * ny + wm[8] * nz;
      let tny = wm[1] * nx + wm[5] * ny + wm[9] * nz;
      let tnz = wm[2] * nx + wm[6] * ny + wm[10] * nz;
      const nLen = Math.hypot(tnx, tny, tnz);
      if (nLen > 1e-8) {
        tnx /= nLen;
        tny /= nLen;
        tnz /= nLen;
      } else {
        tnx = 0;
        tny = 1;
        tnz = 0;
      }
      worldNorm[dst] = tnx;
      worldNorm[dst + 1] = tny;
      worldNorm[dst + 2] = tnz;
    }

    const posView = appendBytes(new Uint8Array(worldPos.buffer), 34962);
    const posAccessor = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: 5126, // FLOAT
      count: vertCount,
      type: 'VEC3',
      min,
      max,
    });

    const normView = appendBytes(new Uint8Array(worldNorm.buffer), 34962);
    const normAccessor = accessors.length;
    accessors.push({
      bufferView: normView,
      componentType: 5126,
      count: vertCount,
      type: 'VEC3',
    });

    const idxArr = new Uint32Array(rd.triangleIndices);
    const idxView = appendBytes(new Uint8Array(idxArr.buffer), 34963);
    const idxAccessor = accessors.length;
    accessors.push({
      bufferView: idxView,
      componentType: 5125, // UNSIGNED_INT
      count: idxArr.length,
      type: 'SCALAR',
    });

    const matIndex = materials.length;
    materials.push({
      name: obj.material.name,
      pbrMetallicRoughness: {
        baseColorFactor: [
          obj.material.baseColor[0],
          obj.material.baseColor[1],
          obj.material.baseColor[2],
          1.0,
        ],
        metallicFactor: obj.material.metallic,
        roughnessFactor: obj.material.roughness,
      },
    });

    const meshIndex = meshes.length;
    meshes.push({
      name: obj.name,
      primitives: [
        {
          attributes: {
            POSITION: posAccessor,
            NORMAL: normAccessor,
          },
          indices: idxAccessor,
          material: matIndex,
          mode: 4, // TRIANGLES
        },
      ],
    });

    const nodeIndex = nodes.length;
    nodes.push({ name: obj.name, mesh: meshIndex });
    rootNodeIndices.push(nodeIndex);
  }

  const combined = new Uint8Array(byteOffset);
  let writePos = 0;
  for (const c of chunks) {
    combined.set(c, writePos);
    writePos += c.byteLength;
  }

  const gltf: Record<string, unknown> = {
    asset: {
      version: '2.0',
      generator: 'Форма3D',
    },
    scene: 0,
    scenes: [{ name: 'Сцена', nodes: rootNodeIndices }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers:
      byteOffset > 0
        ? [
            {
              byteLength: byteOffset,
              uri: `data:application/octet-stream;base64,${bytesToBase64(combined)}`,
            },
          ]
        : [],
  };

  return JSON.stringify(gltf, null, 2);
}

/**
 * Parses a Wavefront OBJ string into one or more editable HalfEdgeMesh parts.
 */
export function importObjToMeshes(text: string, fallbackName = 'Импорт OBJ'): ImportedMeshPart[] {
  const globalVerts: Array<[number, number, number]> = [];
  const rawParts: Array<{ name: string; faces: number[][] }> = [];
  let current = { name: fallbackName, faces: [] as number[][] };

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const keyword = parts[0];

    if (keyword === 'v' && parts.length >= 4) {
      const x = Number.parseFloat(parts[1]);
      const y = Number.parseFloat(parts[2]);
      const z = Number.parseFloat(parts[3]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        globalVerts.push([x, y, z]);
      }
    } else if ((keyword === 'o' || keyword === 'g') && parts.length >= 2) {
      const name = parts.slice(1).join(' ').trim() || fallbackName;
      if (current.faces.length > 0) {
        rawParts.push(current);
        current = { name, faces: [] };
      } else {
        current.name = name;
      }
    } else if (keyword === 'f' && parts.length >= 4) {
      const faceIndices: number[] = [];
      for (let i = 1; i < parts.length; i++) {
        const token = parts[i].split('/')[0];
        const parsed = Number.parseInt(token, 10);
        if (!Number.isFinite(parsed) || parsed === 0) continue;
        const idx = parsed > 0 ? parsed - 1 : globalVerts.length + parsed;
        if (idx >= 0 && idx < globalVerts.length) {
          faceIndices.push(idx);
        }
      }
      // Deduplicate consecutive identical indices.
      const deduped: number[] = [];
      for (let i = 0; i < faceIndices.length; i++) {
        const prev = deduped[deduped.length - 1];
        if (faceIndices[i] !== prev) {
          deduped.push(faceIndices[i]);
        }
      }
      if (deduped.length > 2 && deduped[0] === deduped[deduped.length - 1]) {
        deduped.pop();
      }
      if (deduped.length >= 3) {
        current.faces.push(deduped);
      }
    }
  }

  if (current.faces.length > 0) {
    rawParts.push(current);
  }

  const out: ImportedMeshPart[] = [];
  for (const part of rawParts) {
    const mesh = new HalfEdgeMesh();
    const map = new Map<number, number>();
    for (const face of part.faces) {
      const localIds: number[] = [];
      for (const gi of face) {
        let vid = map.get(gi);
        if (vid === undefined) {
          const [x, y, z] = globalVerts[gi];
          vid = mesh.addVertex(x, y, z).id;
          map.set(gi, vid);
        }
        localIds.push(vid);
      }
      // Ignore degenerate faces with repeated vertex ids.
      if (new Set(localIds).size >= 3) {
        mesh.addFace(localIds, false);
      }
    }
    if (mesh.faceCount > 0) {
      mesh.recomputeBounds();
      mesh.recomputeNormals();
      out.push({ name: part.name, mesh });
    }
  }

  return out;
}

/**
 * Parses binary or ASCII STL bytes into an editable HalfEdgeMesh with vertex welding.
 */
export function importStlToMesh(bytes: Uint8Array, fallbackName = 'Импорт STL'): ImportedMeshPart | null {
  if (bytes.byteLength === 0) return null;

  const triangles: Array<[[number, number, number], [number, number, number], [number, number, number]]> = [];
  let isBinary = false;

  if (bytes.byteLength >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const triCount = view.getUint32(80, true);
    if (84 + triCount * 50 === bytes.byteLength) {
      isBinary = true;
      let offset = 84;
      for (let i = 0; i < triCount; i++) {
        offset += 12; // Skip facet normal; computed by HalfEdgeMesh.
        const v0: [number, number, number] = [
          view.getFloat32(offset, true),
          view.getFloat32(offset + 4, true),
          view.getFloat32(offset + 8, true),
        ];
        offset += 12;
        const v1: [number, number, number] = [
          view.getFloat32(offset, true),
          view.getFloat32(offset + 4, true),
          view.getFloat32(offset + 8, true),
        ];
        offset += 12;
        const v2: [number, number, number] = [
          view.getFloat32(offset, true),
          view.getFloat32(offset + 4, true),
          view.getFloat32(offset + 8, true),
        ];
        offset += 12 + 2; // attribute byte count
        triangles.push([v0, v1, v2]);
      }
    }
  }

  if (!isBinary) {
    const text = new TextDecoder('utf-8').decode(bytes);
    const matches = text.matchAll(/vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g);
    const verts: Array<[number, number, number]> = [];
    for (const m of matches) {
      verts.push([Number.parseFloat(m[1]), Number.parseFloat(m[2]), Number.parseFloat(m[3])]);
    }
    for (let i = 0; i + 2 < verts.length; i += 3) {
      triangles.push([verts[i], verts[i + 1], verts[i + 2]]);
    }
  }

  if (triangles.length === 0) return null;

  const mesh = new HalfEdgeMesh();
  const weldMap = new Map<string, number>();
  const getOrAddVertex = (p: [number, number, number]): number => {
    const key = `${Math.round(p[0] * 1e4)}_${Math.round(p[1] * 1e4)}_${Math.round(p[2] * 1e4)}`;
    let vid = weldMap.get(key);
    if (vid === undefined) {
      vid = mesh.addVertex(p[0], p[1], p[2]).id;
      weldMap.set(key, vid);
    }
    return vid;
  };

  for (const [p0, p1, p2] of triangles) {
    const id0 = getOrAddVertex(p0);
    const id1 = getOrAddVertex(p1);
    const id2 = getOrAddVertex(p2);
    if (id0 !== id1 && id1 !== id2 && id0 !== id2) {
      mesh.addFace([id0, id1, id2], false);
    }
  }

  if (mesh.faceCount === 0) return null;
  mesh.recomputeBounds();
  mesh.recomputeNormals();
  return { name: fallbackName, mesh };
}
