import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSemver, sanitizeFileName, stripFileExtension } from '../appMeta';
import {
  exportSceneToGltf,
  exportSceneToObj,
  exportSceneToStlBinary,
  importObjToMeshes,
  importStlToMesh,
} from '../io/meshFormats';
import {
  deserializeSceneProject,
  mergeProjectIntoScene,
  stringifySceneProject,
} from '../io/projectFormat';
import { parseUpdateResponse } from '../io/updateChecker';
import { SceneGraph } from '../scene/sceneGraph';

test('compareSemver compares versions numerically', () => {
  assert.equal(compareSemver('0.1.0', '0.1.0'), 0);
  assert.equal(compareSemver('v0.1.10', '0.1.2'), 1);
  assert.equal(compareSemver('0.1.2', '0.2.0'), -1);
  assert.equal(compareSemver('1.0', '1.0.0'), 0);
});

test('sanitizeFileName and stripFileExtension preserve Cyrillic names safely', () => {
  assert.equal(sanitizeFileName('Моя модель: 1', '.f3d'), 'Моя модель_ 1.f3d');
  assert.equal(sanitizeFileName('scene.obj', '.obj'), 'scene.obj');
  assert.equal(sanitizeFileName('   ', '.stl'), 'forma3d-scene.stl');
  assert.equal(stripFileExtension('проект.версия1.f3d'), 'проект.версия1');
});

test('projectFormat serializes and restores full scene hierarchy, materials, and visibility', () => {
  const src = new SceneGraph();
  const cube = src.createPrimitiveObject('cube', [1, 2, 3], {
    name: 'Куб А',
    baseColor: [0.2, 0.5, 0.8],
    texturePreset: 'checker',
  });
  cube.transform.setRotation(0, Math.PI / 4, 0);
  const sphere = src.createPrimitiveObject('sphere', [-2, 0, 1], { name: 'Сфера Б' });
  sphere.visible = false;
  const group = src.createGroupObject('Группа 1', [0, 1, 0]);
  src.addObject(group);
  src.addObject(cube, group.id);
  src.addObject(sphere);

  const json = stringifySceneProject(src, {
    projectName: 'Тестовый проект',
    selectedObjectId: cube.id,
    savedAt: '2026-12-22T10:00:00.000Z',
  });

  const dst = new SceneGraph();
  const res = deserializeSceneProject(json, dst);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.projectName, 'Тестовый проект');
  assert.equal(res.objectCount, 3);
  assert.equal(res.selectedObjectId, cube.id);

  const restoredCube = dst.getObject(cube.id);
  assert.ok(restoredCube);
  assert.equal(restoredCube.name, 'Куб А');
  assert.equal(restoredCube.parent?.id, group.id);
  assert.equal(restoredCube.transform.position.x, 1);
  assert.equal(restoredCube.material.texturePreset, 'checker');
  assert.equal(restoredCube.mesh?.faceCount, 6);

  const restoredSphere = dst.getObject(sphere.id);
  assert.ok(restoredSphere);
  assert.equal(restoredSphere.visible, false);

  const bad = deserializeSceneProject('{"not":"a project"}', dst);
  assert.equal(bad.ok, false);
});

test('mergeProjectIntoScene allocates unique IDs and preserves existing scene objects', () => {
  const base = new SceneGraph();
  const orig = base.createPrimitiveObject('cube', [0, 0, 0], { name: 'Исходный' });
  base.addObject(orig);

  const extra = new SceneGraph();
  const extraCube = extra.createPrimitiveObject('cube', [3, 0, 0], { name: 'Добавляемый' });
  extra.addObject(extraCube);
  const json = stringifySceneProject(extra, { projectName: 'Extra', selectedObjectId: extraCube.id });

  const merged = mergeProjectIntoScene(json, base);
  assert.equal(merged.ok, true);
  if (!merged.ok) return;
  assert.equal(merged.rootObjects.length, 1);
  assert.notEqual(merged.rootObjects[0].id, orig.id);
  base.addObject(merged.rootObjects[0]);
  assert.equal(base.getAllObjects().length, 2);
});

test('SceneGraph.duplicateObject creates independent offset copy with cloned mesh', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0], { name: 'Куб' });
  scene.addObject(cube);

  const copy = scene.duplicateObject(cube.id);
  assert.ok(copy);
  assert.notEqual(copy.id, cube.id);
  assert.equal(copy.name, 'Куб (копия)');
  assert.equal(copy.transform.position.x, 1.2);
  assert.equal(copy.mesh?.vertexCount, cube.mesh?.vertexCount);

  // Mutating copy mesh must not mutate source mesh
  const firstVert = Array.from(copy.mesh!.vertices.values())[0];
  firstVert.x += 5;
  const origVert = Array.from(cube.mesh!.vertices.values())[0];
  assert.notEqual(origVert.x, firstVert.x);

  scene.clear();
  assert.equal(scene.getAllObjects().length, 0);
});

test('OBJ export and re-import round-trip preserves vertices and faces', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [2, 0, 0], { name: 'Box' });
  scene.addObject(cube);

  const objText = exportSceneToObj(scene);
  assert.ok(objText.includes('o Box'));
  const parts = importObjToMeshes(objText, 'Box');
  assert.equal(parts.length, 1);
  assert.equal(parts[0].mesh.vertexCount, 8);
  assert.equal(parts[0].mesh.faceCount, 6);
  const xs = Array.from(parts[0].mesh.vertices.values()).map((v) => v.x);
  const centerX = xs.reduce((a, b) => a + b, 0) / xs.length;
  assert.ok(Math.abs(centerX - 2) < 1e-4, `expected centerX ~ 2, got ${centerX}`);
});

test('STL binary export and re-import produces valid byte size and triangles', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0], { name: 'PrintCube' });
  scene.addObject(cube);

  const bytes = exportSceneToStlBinary(scene);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triCount = view.getUint32(80, true);
  assert.equal(triCount, 12);
  assert.equal(bytes.byteLength, 84 + triCount * 50);

  const imported = importStlToMesh(bytes, 'PrintCube');
  assert.ok(imported);
  assert.equal(imported.mesh.faceCount, 12);
  assert.equal(imported.mesh.vertexCount, 8);
});

test('glTF 2.0 export emits valid self-contained document with embedded buffer', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0], { name: 'GltfCube' });
  scene.addObject(cube);

  const raw = exportSceneToGltf(scene);
  const gltf = JSON.parse(raw) as {
    asset: { version: string };
    buffers: Array<{ uri: string; byteLength: number }>;
    meshes: Array<{ primitives: unknown[] }>;
    accessors: Array<{ min?: number[]; max?: number[] }>;
  };
  assert.equal(gltf.asset.version, '2.0');
  assert.equal(gltf.meshes.length, 1);
  assert.ok(gltf.buffers[0].uri.startsWith('data:application/octet-stream;base64,'));
  assert.ok(Array.isArray(gltf.accessors[0].min));
  assert.ok(Array.isArray(gltf.accessors[0].max));
});

test('parseUpdateResponse handles GitHub release and generic manifests', () => {
  const newer = parseUpdateResponse(
    { tag_name: 'v0.2.0', html_url: 'https://example.com/r', body: 'New features' },
    '0.1.3',
    '2026-12-22T00:00:00Z',
  );
  assert.equal(newer.state, 'available');
  if (newer.state === 'available') {
    assert.equal(newer.latestVersion, '0.2.0');
    assert.equal(newer.url, 'https://example.com/r');
  }

  const same = parseUpdateResponse({ version: '0.1.3' }, '0.1.3');
  assert.equal(same.state, 'up-to-date');

  const invalid = parseUpdateResponse({}, '0.1.3');
  assert.equal(invalid.state, 'error');

  const fromArray = parseUpdateResponse(
    [
      {
        tag_name: 'v0.1.99-draft',
        draft: true,
        html_url: 'https://example.com/draft',
      },
      {
        tag_name: 'nightly',
        prerelease: true,
        html_url: 'https://example.com/nightly',
      },
      {
        tag_name: 'v0.1.9-nightly.20261223-090804',
        prerelease: true,
        html_url: 'https://example.com/rel-9',
        assets: [
          {
            name: 'forma3d-debug.apk',
            browser_download_url: 'https://example.com/forma3d-debug.apk',
          },
        ],
      },
      {
        tag_name: 'v0.1.7-nightly.20261222-010000',
        prerelease: true,
        html_url: 'https://example.com/rel-7',
      },
    ],
    '0.1.8',
    '2026-12-23T09:00:00Z',
  );
  assert.equal(fromArray.state, 'available');
  if (fromArray.state === 'available') {
    assert.equal(fromArray.latestVersion, '0.1.9-nightly.20261223-090804');
    assert.equal(fromArray.url, 'https://example.com/forma3d-debug.apk');
  }

  const emptyArray = parseUpdateResponse([], '0.1.9');
  assert.equal(emptyArray.state, 'up-to-date');
});
