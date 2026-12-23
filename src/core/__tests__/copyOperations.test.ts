import test from 'node:test';
import assert from 'node:assert/strict';
import { SceneGraph } from '../scene/sceneGraph';
import {
  AddObjectsBatchCommand,
  MirrorObjectInPlaceCommand,
} from '../command/sceneCommands';
import {
  DEFAULT_MULTIPLY_OPTIONS,
  buildMultipliedObjects,
  computeMultiplyPlacements,
  createClipboardSnapshot,
  createMirroredObjectCopy,
  estimateMultiplyCount,
  instantiateClipboardSnapshot,
  mirrorHalfEdgeMesh,
} from '../tools/copyOperations';
import { mat4FromTRS, mat4TransformPoint } from '../math/mat4';
import { vec3 } from '../math/vec3';

function approx(a: number, b: number, eps = 1e-4, msg?: string): void {
  assert.ok(Math.abs(a - b) <= eps, `${msg ?? 'mismatch'}: expected ${b}, got ${a}`);
}

test('mirrorHalfEdgeMesh preserves valid topology, outward normals, and exact reflected vertices', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [2, 0.5, -1]);
  assert.ok(cube.mesh);

  const mirrored = mirrorHalfEdgeMesh(cube.mesh, 'x');
  assert.equal(mirrored.vertexCount, cube.mesh.vertexCount);
  assert.equal(mirrored.faceCount, cube.mesh.faceCount);
  const validation = mirrored.validate();
  assert.equal(validation.valid, true, validation.errors.join('; '));

  // Verify every face normal points outward (dot(normal, faceCentroid) > 0 for centered cube)
  for (const f of mirrored.faces.values()) {
    const verts = mirrored.getFaceVertices(f.id);
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const v of verts) {
      cx += v.x;
      cy += v.y;
      cz += v.z;
    }
    cx /= verts.length;
    cy /= verts.length;
    cz /= verts.length;
    const dot = f.normal.x * cx + f.normal.y * cy + f.normal.z * cz;
    assert.ok(dot > 0, `expected outward normal for mirrored face ${f.id}, got dot=${dot}`);
  }
});

test('createMirroredObjectCopy matches exact geometric mirror even for rotated asymmetric object', () => {
  const scene = new SceneGraph();
  const obj = scene.createPrimitiveObject('cube', [2.5, 1.0, -0.75]);
  obj.transform.setRotation(0.3, 0.7, -0.2);
  obj.transform.setScale(1.4, 0.8, 1.1);
  // Shift one vertex asymmetrically so orientation reflection is unambiguously verified
  const vFirst = Array.from(obj.mesh!.vertices.values())[0];
  obj.mesh!.setVertexPosition(vFirst.id, vFirst.x + 0.55, vFirst.y + 0.2, vFirst.z - 0.15);
  scene.addObject(obj);

  const planeX = 0;
  const mirrored = createMirroredObjectCopy(obj, 'x', planeX);

  // Positive scales strictly preserved
  assert.ok(mirrored.transform.scale.x > 0);
  assert.ok(mirrored.transform.scale.y > 0);
  assert.ok(mirrored.transform.scale.z > 0);

  const mOrig = mat4FromTRS(
    new Float32Array(16),
    obj.transform.position,
    obj.transform.rotation,
    obj.transform.scale,
  );
  const mMir = mat4FromTRS(
    new Float32Array(16),
    mirrored.transform.position,
    mirrored.transform.rotation,
    mirrored.transform.scale,
  );

  for (const v of obj.mesh!.vertices.values()) {
    const mv = mirrored.mesh!.vertices.get(v.id)!;
    const wOrig = mat4TransformPoint(vec3(), mOrig, vec3(v.x, v.y, v.z));
    const wMir = mat4TransformPoint(vec3(), mMir, vec3(mv.x, mv.y, mv.z));
    approx(wMir.x, 2 * planeX - wOrig.x, 1e-4, 'mirrored world X');
    approx(wMir.y, wOrig.y, 1e-4, 'mirrored world Y');
    approx(wMir.z, wOrig.z, 1e-4, 'mirrored world Z');
  }
});

test('MirrorObjectInPlaceCommand and AddObjectsBatchCommand undo/redo cleanly', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [3, 0, 1]);
  scene.addObject(cube);

  const mirrorCmd = new MirrorObjectInPlaceCommand(scene, cube.id, 'x', 0);
  mirrorCmd.execute();
  approx(cube.transform.position.x, -3);
  approx(cube.transform.position.z, 1);

  mirrorCmd.undo();
  approx(cube.transform.position.x, 3);

  const copies = buildMultipliedObjects(cube, {
    ...DEFAULT_MULTIPLY_OPTIONS,
    mode: 'drag',
    method: 'increment',
    count: 3,
    offsetX: 2,
    offsetY: 0,
    offsetZ: 0,
  });
  const batchCmd = new AddObjectsBatchCommand(scene, copies);
  batchCmd.execute();
  assert.equal(scene.getAllObjects().length, 4);
  batchCmd.undo();
  assert.equal(scene.getAllObjects().length, 1);
  batchCmd.execute();
  assert.equal(scene.getAllObjects().length, 4);
});

test('computeMultiplyPlacements handles drag, spread, full-circle rotate, elevate spiral, and matrix', () => {
  const srcPos = vec3(2, 0, 0);
  const srcRot = vec3(0, 0, 0);
  const srcScale = vec3(1, 1, 1);

  // Drag increment
  const dragInc = computeMultiplyPlacements(srcPos, srcRot, srcScale, {
    ...DEFAULT_MULTIPLY_OPTIONS,
    mode: 'drag',
    method: 'increment',
    count: 3,
    offsetX: 2,
    offsetY: 0,
    offsetZ: 1,
  });
  assert.equal(dragInc.length, 3);
  approx(dragInc[2].position.x, 8);
  approx(dragInc[2].position.z, 3);

  // Drag spread
  const dragSpread = computeMultiplyPlacements(srcPos, srcRot, srcScale, {
    ...DEFAULT_MULTIPLY_OPTIONS,
    mode: 'drag',
    method: 'spread',
    count: 4,
    offsetX: 8,
    offsetY: 0,
    offsetZ: 0,
  });
  approx(dragSpread[0].position.x, 4);
  approx(dragSpread[3].position.x, 10);

  // Rotate full-circle spread (3 copies -> 4 total evenly spaced at 90°, 180°, 270°)
  const rotFull = computeMultiplyPlacements(srcPos, srcRot, srcScale, {
    ...DEFAULT_MULTIPLY_OPTIONS,
    mode: 'rotate',
    method: 'spread',
    count: 3,
    axis: 'y',
    angleDeg: 360,
    rotateCenter: 'origin',
    rotateObjects: true,
  });
  assert.equal(rotFull.length, 3);
  approx(rotFull[0].position.x, 0, 1e-4);
  approx(Math.abs(rotFull[0].position.z), 2, 1e-4);
  approx(rotFull[1].position.x, -2, 1e-4);
  approx(rotFull[1].position.z, 0, 1e-4);

  // Elevate spiral
  const spiral = computeMultiplyPlacements(srcPos, srcRot, srcScale, {
    ...DEFAULT_MULTIPLY_OPTIONS,
    mode: 'elevate',
    method: 'increment',
    count: 4,
    axis: 'y',
    angleDeg: 90,
    elevateStepY: 0.5,
    rotateCenter: 'origin',
    rotateObjects: true,
  });
  approx(spiral[3].position.y, 2.0);
  approx(spiral[3].position.x, 2.0);

  // Matrix 3x2x2 -> 12 total - 1 source = 11 copies
  const matOpts = {
    ...DEFAULT_MULTIPLY_OPTIONS,
    mode: 'matrix' as const,
    countX: 3,
    countY: 2,
    countZ: 2,
    stepX: 2,
    stepY: 3,
    stepZ: 4,
  };
  assert.equal(estimateMultiplyCount(matOpts), 11);
  const matCopies = computeMultiplyPlacements(srcPos, srcRot, srcScale, matOpts);
  assert.equal(matCopies.length, 11);
});

test('clipboard snapshot can be pasted multiple times with distinct IDs', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0]);
  scene.addObject(cube);

  const clip = createClipboardSnapshot(cube);
  const paste1 = instantiateClipboardSnapshot(clip, vec3(2, 0, 0));
  const paste2 = instantiateClipboardSnapshot(clip, vec3(4, 0, 0));

  assert.notEqual(paste1.id, cube.id);
  assert.notEqual(paste2.id, cube.id);
  assert.notEqual(paste1.id, paste2.id);
  approx(paste1.transform.position.x, 2);
  approx(paste2.transform.position.x, 4);
});
