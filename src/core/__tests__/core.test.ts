import test from 'node:test';
import assert from 'node:assert/strict';
import { CommandHistory } from '../command/command';
import {
  AddObjectCommand,
  CreateGroupCommand,
  DeleteObjectCommand,
  RenameObjectCommand,
  ToggleVisibilityCommand,
  UngroupCommand,
  UpdateObjectMaterialCommand,
  UpdateObjectParamsCommand,
} from '../command/sceneCommands';
import {
  TransformObjectCommand,
  TransformVerticesCommand,
} from '../command/transformCommands';
import { Frustum } from '../math/frustum';
import {
  composeAxisRotationEuler,
  mat4LookAt,
  mat4Multiply,
  mat4Ortho,
  mat4Perspective,
  mat4Create,
  mat4RotationFromEulerXYZ,
  mat4TransformPoint,
} from '../math/mat4';
import { vec3, type Vec3 } from '../math/vec3';
import {
  createCubeMesh,
  createCylinderMesh,
  createPlaneMesh,
  createPrimitiveMesh,
  createSphereMesh,
  createTorusMesh,
  getDefaultPrimitiveParams,
  type PrimitiveType,
} from '../mesh/primitives';
import { buildRenderMeshData } from '../mesh/triangulate';
import { cloneMaterial } from '../scene/material';
import { SceneGraph } from '../scene/sceneGraph';
import {
  computeSelectionLocalPivot,
  computeSelectionWorldPivot,
  createSelectionState,
  getSelectedMeshVertexIds,
} from '../selection/selection';
import { BvhTree } from '../spatial/bvh';
import {
  pickElementsInBox,
  pickMeshElement,
  pickSceneObject,
  screenPointToWorldRay,
} from '../spatial/picking';
import {
  ModifyMeshCommand,
  snapshotSelection,
} from '../command/modelingCommands';
import { HalfEdgeMesh } from '../mesh/halfEdge';
import {
  bevelSelection,
  closeMeshOpenings,
  countOpenBoundaryEdges,
  deleteMeshSelection,
  extrudeSelection,
  insetSelection,
  loopCutSelection,
  mergeSelection,
} from '../mesh/modelingTools';
import {
  closestParameterOnAxis,
  computeSignedAngleDelta,
  extractBasisFromWorldMatrix,
  hitTestGizmo,
  projectWorldPoint,
  resolveGizmoBasis,
  resolveTransformSpace,
} from '../tools/gizmoMath';
import {
  computeAxisConstrainedSnapDelta,
  findGeometrySnapTarget,
  snapAngleDeltaRadians,
  snapScalarToStep,
  snapScaleFactor,
  snapVec3ToGrid,
  type SnapTypesMap,
} from '../tools/snapping';
import {
  clipRayToKeepHalfSpace,
  computeObjectWorldCenterAndRadius,
  computeViewAnglesForNormal,
  createDefaultSectionPlane,
  createSectionPlaneFromScreenLine,
  cycleViewPreset,
  detectTwoFingerViewSwipe,
  flipSectionPlane,
  formatActiveViewLabel,
  getEffectiveClipPlane,
  getViewPresetInfo,
  isPointClippedByPlane,
  setSectionOffset,
  setSectionTiltAngles,
  shouldAllowTwoFingerViewSwipe,
  shouldSingleDragPanInView,
  VIEW_PRESETS,
} from '../tools/sectionPlane';

test('cube half-edge mesh has valid closed manifold quad topology', () => {
  const cube = createCubeMesh(2);
  assert.equal(cube.vertexCount, 8);
  assert.equal(cube.edgeCount, 12);
  assert.equal(cube.faceCount, 6);
  assert.equal(cube.halfEdgeCount, 24);

  const validation = cube.validate();
  assert.equal(validation.valid, true, validation.errors.join('\n'));

  for (const face of cube.faces.values()) {
    assert.equal(face.degree, 4);
  }

  // Every edge in a closed cube has a twin
  for (const he of cube.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }

  const rd = buildRenderMeshData(cube);
  assert.equal(rd.faceCount, 6);
  assert.equal(rd.edgeCount, 12);
  assert.equal(rd.triangleCount, 12);
  assert.equal(rd.edgeIndices.length, 24);
});

test('cylinder uses true n-gon caps and ear-clips cleanly', () => {
  const cyl = createCylinderMesh(1, 2, 16);
  assert.equal(cyl.vertexCount, 32);
  assert.equal(cyl.faceCount, 18); // 16 side quads + 2 16-gon caps

  const validation = cyl.validate();
  assert.equal(validation.valid, true, validation.errors.join('\n'));

  const degrees = Array.from(cyl.faces.values()).map((f) => f.degree);
  assert.equal(degrees.filter((d) => d === 16).length, 2);
  assert.equal(degrees.filter((d) => d === 4).length, 16);

  const rd = buildRenderMeshData(cyl);
  // 16 quads * 2 tris + 2 * (16 - 2) cap tris = 32 + 28 = 60
  assert.equal(rd.triangleCount, 60);
  // Logical edges: 16 bottom + 16 top + 16 vertical = 48
  assert.equal(rd.edgeCount, 48);
});

test('all five primitives validate and yield finite normals & bounds', () => {
  const types: PrimitiveType[] = ['cube', 'sphere', 'cylinder', 'plane', 'torus'];
  for (const type of types) {
    const mesh = createPrimitiveMesh(type);
    const val = mesh.validate();
    assert.equal(val.valid, true, `${type} failed validation: ${val.errors.join('; ')}`);

    const rd = buildRenderMeshData(mesh);
    assert.ok(rd.triangleCount > 0, `${type} has zero triangles`);
    assert.ok(rd.edgeCount > 0, `${type} has zero edges`);
    for (let i = 0; i < rd.vertices.length; i++) {
      assert.ok(Number.isFinite(rd.vertices[i]), `${type} vertex float ${i} is not finite`);
    }
  }

  assert.equal(createPlaneMesh().faceCount, 1);
  assert.ok(createSphereMesh().faceCount > 100);
  assert.ok(createTorusMesh().faceCount > 100);
});

test('all five primitives have origin at geometric center (0, 0, 0)', () => {
  const types: PrimitiveType[] = ['cube', 'sphere', 'cylinder', 'plane', 'torus'];
  for (const type of types) {
    const mesh = createPrimitiveMesh(type);
    const b = mesh.localBounds;
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    assert.ok(Math.abs(cx) < 1e-5, `${type} center X expected 0, got ${cx}`);
    assert.ok(Math.abs(cy) < 1e-5, `${type} center Y expected 0, got ${cy}`);
    assert.ok(Math.abs(cz) < 1e-5, `${type} center Z expected 0, got ${cz}`);
  }
});

test('BVH raycast hits cube front face and misses off-axis ray', () => {
  const cube = createCubeMesh(2); // X,Y,Z in [-1,1]
  const rd = buildRenderMeshData(cube);
  const bvh = new BvhTree(rd);
  assert.ok(bvh.nodeCount > 0);

  const hit = bvh.raycast({
    origin: vec3(0, 0, 5),
    direction: vec3(0, 0, -1),
  });
  assert.ok(hit !== null, 'Expected hit on cube front face');
  assert.ok(Math.abs(hit!.distance - 4) < 1e-4, `Expected dist 4, got ${hit!.distance}`);
  assert.ok(Math.abs(hit!.hitPoint.z - 1) < 1e-4);

  const miss = bvh.raycast({
    origin: vec3(5, 0, 5),
    direction: vec3(0, 0, -1),
  });
  assert.equal(miss, null, 'Expected miss outside cube');
});

test('frustum culls box behind camera and accepts box in front', () => {
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, vec3(0, 2, 8), vec3(0, 0, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);

  const frustum = new Frustum();
  frustum.setFromViewProjection(vp);

  assert.equal(
    frustum.intersectsAabb({ minX: -1, minY: -1, minZ: -1, maxX: 1, maxY: 1, maxZ: 1 }),
    true,
  );
  assert.equal(
    frustum.intersectsAabb({ minX: -1, minY: -1, minZ: 20, maxX: 1, maxY: 1, maxZ: 22 }),
    false,
  );
});

test('scene graph hierarchy propagates world transforms and command undo/redo works', () => {
  const scene = new SceneGraph();
  const history = new CommandHistory(20);

  const parent = scene.createPrimitiveObject('cube', [3, 0, 0]);
  const child = scene.createPrimitiveObject('sphere', [0, 2, 0]);

  history.execute(new AddObjectCommand(scene, parent));
  history.execute(new AddObjectCommand(scene, child, parent.id));

  assert.equal(scene.getAllObjects().length, 2);
  scene.updateWorldMatrices();
  assert.equal(child.transform.worldMatrix[12], 3);
  assert.equal(child.transform.worldMatrix[13], 2);

  history.execute(new ToggleVisibilityCommand(scene, child.id, false));
  assert.equal(scene.getObject(child.id)?.visible, false);

  history.undo();
  assert.equal(scene.getObject(child.id)?.visible, true);

  history.execute(new DeleteObjectCommand(scene, child.id));
  assert.equal(scene.getAllObjects().length, 1);

  history.undo();
  assert.equal(scene.getAllObjects().length, 2);
  assert.equal(scene.getObject(child.id)?.parent?.id, parent.id);

  history.redo();
  assert.equal(scene.getAllObjects().length, 1);
  assert.equal(history.canUndo, true);
});

test('partial vertex position updates preserve topology and record bufferSubData slot range', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0]);
  scene.addObject(cube);

  const initialData = cube.getRenderData()!;
  assert.ok(initialData.vertices.length > 0);
  cube.mesh!.dirty.clearAll();

  const firstVertex = Array.from(cube.mesh!.vertices.values())[0];
  cube.mesh!.applyVertexPositions(new Map([[firstVertex.id, { x: -2.0, y: 0.5, z: 1.5 }]]));

  assert.equal(cube.mesh!.dirty.topologyDirty, false);
  const updatedData = cube.getRenderData()!;
  assert.equal(updatedData, initialData); // Same Float32Array updated in-place

  const slotRange = cube.mesh!.dirty.consumeVertexRange();
  assert.ok(slotRange !== null && slotRange.end > slotRange.start);
});

test('picking selects visible objects, faces, edges, and vertices accurately', () => {
  const scene = new SceneGraph();
  const cubeA = scene.createPrimitiveObject('cube', [-3, 0, 0]);
  const cubeB = scene.createPrimitiveObject('cube', [3, 0, 0]);
  scene.addObject(cubeA);
  scene.addObject(cubeB);
  scene.updateWorldMatrices();

  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, vec3(0, 3, 10), vec3(0, 0, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);

  // Project front face center of cubeB (+Z side = 0.8) to screen coords
  const projB = projectWorldPoint(vec3(3, 0, 0.8), vp, 1280, 720);
  assert.equal(projB.visible, true);

  const rayB = screenPointToWorldRay(projB.x, projB.y, 1280, 720, vp);
  const objHit = pickSceneObject(scene, rayB);
  assert.equal(objHit?.objectId, cubeB.id);

  // Face pick on cubeB
  const faceHit = pickMeshElement(cubeB, 'face', rayB, projB.x, projB.y, 1280, 720, vp, 24, scene);
  assert.ok(faceHit !== null && faceHit.mode === 'face');

  // Vertex pick near the closest front-top-right corner of cubeB (+0.8, +0.8, +0.8)
  const frontVert = Array.from(cubeB.mesh!.vertices.values()).find(
    (v) => v.x > 0 && v.y > 0 && v.z > 0,
  )!;
  const worldCorner = vec3(3 + frontVert.x, frontVert.y, frontVert.z);
  const projV = projectWorldPoint(worldCorner, vp, 1280, 720);
  const rayV = screenPointToWorldRay(projV.x, projV.y, 1280, 720, vp);
  const vertHit = pickMeshElement(cubeB, 'vertex', rayV, projV.x, projV.y, 1280, 720, vp, 24, scene);
  assert.equal(vertHit?.mode, 'vertex');
  assert.equal(vertHit?.elementId, frontVert.id);

  // Edge pick near front-top edge midpoint of cubeB
  const topFrontEdge = Array.from(cubeB.mesh!.edges.values()).find((edge) => {
    const he = cubeB.mesh!.halfEdges.get(edge.halfEdgeId)!;
    const va = cubeB.mesh!.vertices.get(he.originVertexId)!;
    const vb = cubeB.mesh!.vertices.get(he.targetVertexId)!;
    return va.y > 0 && vb.y > 0 && va.z > 0 && vb.z > 0;
  })!;
  const he = cubeB.mesh!.halfEdges.get(topFrontEdge.halfEdgeId)!;
  const va = cubeB.mesh!.vertices.get(he.originVertexId)!;
  const vb = cubeB.mesh!.vertices.get(he.targetVertexId)!;
  const midWorld = vec3(3 + (va.x + vb.x) * 0.5, (va.y + vb.y) * 0.5, (va.z + vb.z) * 0.5);
  const projE = projectWorldPoint(midWorld, vp, 1280, 720);
  const rayE = screenPointToWorldRay(projE.x, projE.y, 1280, 720, vp);
  const edgeHit = pickMeshElement(cubeB, 'edge', rayE, projE.x, projE.y, 1280, 720, vp, 24, scene);
  assert.equal(edgeHit?.mode, 'edge');
  assert.equal(edgeHit?.elementId, topFrontEdge.id);
});

test('gizmo math hit-tests handles and computes axis/angle deltas accurately', () => {
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, vec3(0, 2, 8), vec3(0, 0, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);

  const pivot = vec3(0, 0, 0);
  const gizmoScale = 1.0;

  // Center handle hit
  const centerScreen = projectWorldPoint(pivot, vp, 1280, 720);
  assert.equal(
    hitTestGizmo(centerScreen.x, centerScreen.y, pivot, gizmoScale, 'translate', vp, 1280, 720, 22),
    'center',
  );

  // +X tip hit
  const xTipScreen = projectWorldPoint(vec3(0.8, 0, 0), vp, 1280, 720);
  assert.equal(
    hitTestGizmo(xTipScreen.x, xTipScreen.y, pivot, gizmoScale, 'translate', vp, 1280, 720, 22),
    'x',
  );

  // Rotation ring hit (+Y ring at XZ radius 0.88)
  const yRingScreen = projectWorldPoint(vec3(0.88, 0, 0), vp, 1280, 720);
  assert.equal(
    hitTestGizmo(yRingScreen.x, yRingScreen.y, pivot, gizmoScale, 'rotate', vp, 1280, 720, 22),
    'y',
  );

  // Ray-axis parameter test
  const param = closestParameterOnAxis(
    vec3(0, 0, 0),
    vec3(1, 0, 0),
    { origin: vec3(2.5, 0, 5), direction: vec3(0, 0, -1) },
  );
  assert.ok(param !== null && Math.abs(param - 2.5) < 1e-4);

  // Signed rotation angle test around +Y
  const angle = computeSignedAngleDelta(
    vec3(0, 0, 0),
    vec3(0, 1, 0),
    vec3(1, 0, 0),
    vec3(0, 0, -1),
  );
  assert.ok(Math.abs(angle - Math.PI / 2) < 1e-4);
});

test('TransformObjectCommand and TransformVerticesCommand undo/redo cleanly', () => {
  const scene = new SceneGraph();
  const history = new CommandHistory(20);
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0]);
  scene.addObject(cube);

  const before = {
    position: { ...cube.transform.position },
    rotation: { ...cube.transform.rotation },
    scale: { ...cube.transform.scale },
  };
  const after = {
    position: vec3(2, 1, -1),
    rotation: vec3(0, 0.5, 0),
    scale: vec3(1.5, 1.5, 1.5),
  };

  history.execute(new TransformObjectCommand(scene, cube.id, before, after, 'Перемещение'));
  assert.equal(cube.transform.position.x, 2);
  assert.equal(cube.transform.scale.y, 1.5);

  history.undo();
  assert.equal(cube.transform.position.x, 0);
  assert.equal(cube.transform.scale.y, 1);

  history.redo();
  assert.equal(cube.transform.position.x, 2);

  // Sub-element face vertex transform
  const sel = createSelectionState(cube.id);
  sel.mode = 'face';
  const topFace = Array.from(cube.mesh!.faces.values()).find((f) => f.normal.y > 0.9)!;
  sel.selectedFaceIds.add(topFace.id);

  const vids = getSelectedMeshVertexIds(cube.mesh!, sel);
  assert.equal(vids.length, 4);
  const pivotBefore = computeSelectionLocalPivot(cube.mesh!, sel)!;
  assert.ok(pivotBefore.y > 0.7);

  const beforeVerts = new Map<number, Vec3>();
  const afterVerts = new Map<number, Vec3>();
  for (const vid of vids) {
    const v = cube.mesh!.vertices.get(vid)!;
    beforeVerts.set(vid, { x: v.x, y: v.y, z: v.z });
    afterVerts.set(vid, { x: v.x, y: v.y + 1.0, z: v.z });
  }

  history.execute(new TransformVerticesCommand(scene, cube.id, beforeVerts, afterVerts, 'Перемещение'));
  const pivotAfter = computeSelectionLocalPivot(cube.mesh!, sel)!;
  assert.ok(Math.abs(pivotAfter.y - (pivotBefore.y + 1.0)) < 1e-4);

  history.undo();
  const pivotRestored = computeSelectionLocalPivot(cube.mesh!, sel)!;
  assert.ok(Math.abs(pivotRestored.y - pivotBefore.y) < 1e-4);
});

test('world & local axis rotation composition and oriented gizmo basis behave accurately', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0]);
  scene.addObject(cube);

  // Rotate cube +90 deg around Y: local +X now points along world -Z
  cube.transform.setRotation(0, Math.PI / 2, 0);
  scene.updateWorldMatrices();

  assert.equal(resolveTransformSpace('auto', 'translate'), 'world');
  assert.equal(resolveTransformSpace('auto', 'rotate'), 'local');
  assert.equal(resolveTransformSpace('auto', 'scale'), 'local');
  assert.equal(resolveTransformSpace('world', 'scale'), 'world');
  assert.equal(resolveTransformSpace('local', 'translate'), 'local');

  const localBasis = resolveGizmoBasis('auto', 'scale', cube.transform.worldMatrix);
  assert.ok(Math.abs(localBasis.x.z - -1) < 1e-5);
  assert.ok(Math.abs(localBasis.z.x - 1) < 1e-5);

  const worldBasis = resolveGizmoBasis('auto', 'translate', cube.transform.worldMatrix);
  assert.equal(worldBasis.x.x, 1);
  assert.equal(worldBasis.x.z, 0);

  // Compose a +90 deg rotation around WORLD X on top of Y=90deg:
  // Original local +Y = (0, 1, 0) rotated around World X (+90 deg) should move to (0, 0, 1)!
  const nextEuler = composeAxisRotationEuler(cube.transform.rotation, vec3(1, 0, 0), Math.PI / 2);
  const rMat = mat4RotationFromEulerXYZ(mat4Create(), nextEuler);
  const rotatedY = mat4TransformPoint(vec3(), rMat, vec3(0, 1, 0));
  assert.ok(Math.abs(rotatedY.x) < 1e-5);
  assert.ok(Math.abs(rotatedY.y) < 1e-5);
  assert.ok(Math.abs(rotatedY.z - 1) < 1e-5);

  // Oriented hitTestGizmo hits local +X tip (which is at world 0,0,-0.8) after Y=90deg rotation
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, vec3(4, 3, 6), vec3(0, 0, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);

  const basis = extractBasisFromWorldMatrix(cube.transform.worldMatrix);
  const localXTip = projectWorldPoint(vec3(0, 0, -0.8), vp, 1280, 720);
  assert.equal(
    hitTestGizmo(localXTip.x, localXTip.y, vec3(0, 0, 0), 1.0, 'scale', vp, 1280, 720, 22, basis),
    'x',
  );
});

test('Stage 3 extrude (face, region, boundary edge) maintains valid closed/open topology', () => {
  // Single face extrude on cube: 6 -> 10 faces, 8 -> 12 verts, closed manifold
  const cube = createCubeMesh(2);
  const sel = createSelectionState(1);
  sel.mode = 'face';
  const topFace = Array.from(cube.faces.values()).find((f) => f.normal.y > 0.9)!;
  sel.selectedFaceIds.add(topFace.id);

  const r1 = extrudeSelection(cube, sel, 0.75);
  assert.equal(r1.applied, true);
  assert.equal(cube.faceCount, 10);
  assert.equal(cube.vertexCount, 12);
  const val1 = cube.validate();
  assert.equal(val1.valid, true, val1.errors.join('\n'));
  for (const he of cube.halfEdges.values()) {
    assert.notEqual(he.twinId, -1, 'Extruded cube must remain watertight');
  }
  assert.ok(cube.localBounds.maxY > 1.7);

  // Region extrude (2 adjacent faces)
  const cube2 = createCubeMesh(2);
  const sel2 = createSelectionState(1);
  sel2.mode = 'face';
  const fList = Array.from(cube2.faces.values());
  sel2.selectedFaceIds.add(fList[4].id); // top
  sel2.selectedFaceIds.add(fList[0].id); // front
  const r2 = extrudeSelection(cube2, sel2, 0.5);
  assert.equal(r2.applied, true);
  const val2 = cube2.validate();
  assert.equal(val2.valid, true, val2.errors.join('\n'));
  for (const he of cube2.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }

  // Boundary edge extrude on plane
  const plane = createPlaneMesh(2);
  const selEdge = createSelectionState(1);
  selEdge.mode = 'edge';
  const firstEdge = Array.from(plane.edges.values())[0];
  selEdge.selectedEdgeIds.add(firstEdge.id);
  const r3 = extrudeSelection(plane, selEdge, 1.0);
  assert.equal(r3.applied, true);
  assert.equal(plane.faceCount, 2);
  const val3 = plane.validate();
  assert.equal(val3.valid, true, val3.errors.join('\n'));
});

test('Stage 3 inset creates inner face + 4 border quads cleanly', () => {
  const cube = createCubeMesh(2);
  const sel = createSelectionState(1);
  sel.mode = 'face';
  const topFace = Array.from(cube.faces.values()).find((f) => f.normal.y > 0.9)!;
  sel.selectedFaceIds.add(topFace.id);

  const res = insetSelection(cube, sel, 0.35);
  assert.equal(res.applied, true);
  assert.equal(cube.faceCount, 10);
  assert.equal(cube.vertexCount, 12);
  const val = cube.validate();
  assert.equal(val.valid, true, val.errors.join('\n'));
  for (const he of cube.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }
  const innerFace = cube.faces.get(res.selectedFaceIds[0])!;
  assert.ok(innerFace.normal.y > 0.9);
});

test('Stage 3 bevel works on vertex chamfer, 1 edge, face boundary, and all 12 cube edges with outward normals', () => {
  // 1. Vertex chamfer
  const cVert = createCubeMesh(2);
  const sVert = createSelectionState(1);
  sVert.mode = 'vertex';
  sVert.selectedVertexIds.add(Array.from(cVert.vertices.keys())[0]);
  const rVert = bevelSelection(cVert, sVert, 0.25);
  assert.equal(rVert.applied, true);
  assert.equal(cVert.faceCount, 7);
  const vVal = cVert.validate();
  assert.equal(vVal.valid, true, `Vertex bevel invalid: ${vVal.errors.join('\n')}`);
  for (const he of cVert.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }

  // 2. Single edge bevel
  const c1 = createCubeMesh(2);
  const s1 = createSelectionState(1);
  s1.mode = 'edge';
  s1.selectedEdgeIds.add(Array.from(c1.edges.keys())[0]);
  const r1 = bevelSelection(c1, s1, 0.2);
  assert.equal(r1.applied, true);
  assert.equal(c1.faceCount, 7);
  const v1 = c1.validate();
  assert.equal(v1.valid, true, `Single edge bevel invalid: ${v1.errors.join('\n')}`);
  for (const he of c1.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }

  // 3. Face-boundary bevel (top face = 4 edges)
  const cFace = createCubeMesh(2);
  const sFace = createSelectionState(1);
  sFace.mode = 'face';
  const topF = Array.from(cFace.faces.values()).find((f) => f.normal.y > 0.9)!;
  sFace.selectedFaceIds.add(topF.id);
  const rFace = bevelSelection(cFace, sFace, 0.18);
  assert.equal(rFace.applied, true);
  const vFace = cFace.validate();
  assert.equal(vFace.valid, true, `Face bevel invalid: ${vFace.errors.join('\n')}`);
  for (const he of cFace.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }

  // 4. All 12 edges bevel (6 original + 12 edge quads + 8 corner triangle caps = 26 faces)
  const cAll = createCubeMesh(2);
  const sAll = createSelectionState(1);
  sAll.mode = 'edge';
  for (const eid of cAll.edges.keys()) sAll.selectedEdgeIds.add(eid);
  const rAll = bevelSelection(cAll, sAll, 0.16);
  assert.equal(rAll.applied, true);
  assert.equal(cAll.faceCount, 26);
  const vAll = cAll.validate();
  assert.equal(vAll.valid, true, `All-edge bevel invalid: ${vAll.errors.join('\n')}`);
  for (const he of cAll.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }

  // Verify outward normals from centered cube center (0, 0, 0)
  for (const face of cAll.faces.values()) {
    const verts = cAll.getFaceVertices(face.id);
    const cx = verts.reduce((s, v) => s + v.x, 0) / verts.length;
    const cy = verts.reduce((s, v) => s + v.y, 0) / verts.length;
    const cz = verts.reduce((s, v) => s + v.z, 0) / verts.length;
    const dot = (cx - 0) * face.normal.x + (cy - 0) * face.normal.y + (cz - 0) * face.normal.z;
    assert.ok(dot > 0, `Beveled face ${face.id} has inverted normal (dot=${dot})`);
  }
});

test('Stage 3 loop cut splits quad rings on cube and handles n-gon cylinder caps without cracks', () => {
  const cube = createCubeMesh(2);
  const sel = createSelectionState(1);
  sel.mode = 'edge';
  sel.selectedEdgeIds.add(Array.from(cube.edges.keys())[0]);

  const res = loopCutSelection(cube, sel, 0.35);
  assert.equal(res.applied, true);
  // Cube loop cut splits 4 quads around the ring -> 6 - 4 + 8 = 10 faces
  assert.equal(cube.faceCount, 10);
  const val = cube.validate();
  assert.equal(val.valid, true, val.errors.join('\n'));
  for (const he of cube.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }

  // Cylinder vertical edge loop cut splits all 16 side quads + 2 caps cleanly
  const cyl = createCylinderMesh(1, 2, 16);
  const cSel = createSelectionState(1);
  cSel.mode = 'edge';
  // Find a vertical edge
  for (const edge of cyl.edges.values()) {
    const he = cyl.halfEdges.get(edge.halfEdgeId)!;
    const va = cyl.vertices.get(he.originVertexId)!;
    const vb = cyl.vertices.get(he.targetVertexId)!;
    if (Math.abs(va.y - vb.y) > 0.5) {
      cSel.selectedEdgeIds.add(edge.id);
      break;
    }
  }
  const cRes = loopCutSelection(cyl, cSel, 0.5);
  assert.equal(cRes.applied, true);
  assert.equal(cyl.faceCount, 18 + 16);
  const cVal = cyl.validate();
  assert.equal(cVal.valid, true, cVal.errors.join('\n'));
  for (const he of cyl.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }
});

test('Stage 3 merge, delete, and ModifyMeshCommand single-step undo/redo work cleanly', () => {
  // Vertex merge on cube (merge two top vertices into wedge)
  const cube = createCubeMesh(2);
  const topFace = Array.from(cube.faces.values()).find((f) => f.normal.y > 0.9)!;
  const topVerts = cube.getFaceVertexIds(topFace.id);
  const mSel = createSelectionState(1);
  mSel.mode = 'vertex';
  mSel.selectedVertexIds.add(topVerts[0]);
  mSel.selectedVertexIds.add(topVerts[1]);

  const mRes = mergeSelection(cube, mSel);
  assert.equal(mRes.applied, true);
  assert.equal(cube.vertexCount, 7);
  const mVal = cube.validate();
  assert.equal(mVal.valid, true, mVal.errors.join('\n'));
  for (const he of cube.halfEdges.values()) {
    assert.notEqual(he.twinId, -1);
  }

  // Delete top face of cube -> 5 open faces
  const cDel = createCubeMesh(2);
  const dSel = createSelectionState(1);
  dSel.mode = 'face';
  const delTop = Array.from(cDel.faces.values()).find((f) => f.normal.y > 0.9)!;
  dSel.selectedFaceIds.add(delTop.id);
  const dRes = deleteMeshSelection(cDel, dSel);
  assert.equal(dRes.applied, true);
  assert.equal(cDel.faceCount, 5);
  const dVal = cDel.validate();
  assert.equal(dVal.valid, true, dVal.errors.join('\n'));

  // ModifyMeshCommand + updateAfterState keeps single undo step
  const scene = new SceneGraph();
  const history = new CommandHistory(20);
  const obj = scene.createPrimitiveObject('cube', [0, 0, 0]);
  scene.addObject(obj);

  const selState = createSelectionState(obj.id);
  selState.mode = 'face';
  const tFace = Array.from(obj.mesh!.faces.values()).find((f) => f.normal.y > 0.9)!;
  selState.selectedFaceIds.add(tFace.id);

  let latestRestored = snapshotSelection(selState);
  const beforeMesh = obj.mesh!.captureSnapshot();
  const beforeSel = snapshotSelection(selState);

  const ex1 = extrudeSelection(obj.mesh!, selState, 0.5);
  assert.equal(ex1.applied, true);
  const afterSel1 = {
    mode: ex1.nextSelectionMode ?? selState.mode,
    selectedObjectId: obj.id,
    selectedVertexIds: ex1.selectedVertexIds,
    selectedEdgeIds: ex1.selectedEdgeIds,
    selectedFaceIds: ex1.selectedFaceIds,
  };
  const cmd = new ModifyMeshCommand(
    scene,
    obj.id,
    beforeMesh,
    obj.mesh!.captureSnapshot(),
    beforeSel,
    afterSel1,
    'Экструзия',
    (snap) => {
      latestRestored = snap;
    },
  );
  history.execute(cmd);
  assert.equal(obj.mesh!.faceCount, 10);

  // Adjust live parameter to 1.2 without pushing second undo command
  obj.mesh!.restoreSnapshot(beforeMesh);
  const ex2 = extrudeSelection(obj.mesh!, selState, 1.2);
  assert.equal(ex2.applied, true);
  cmd.updateAfterState(obj.mesh!.captureSnapshot(), {
    mode: ex2.nextSelectionMode ?? selState.mode,
    selectedObjectId: obj.id,
    selectedVertexIds: ex2.selectedVertexIds,
    selectedEdgeIds: ex2.selectedEdgeIds,
    selectedFaceIds: ex2.selectedFaceIds,
  });
  assert.ok(obj.mesh!.localBounds.maxY > 1.95);
  assert.equal(history.canUndo, true);

  history.undo();
  assert.equal(obj.mesh!.faceCount, 6);
  assert.deepEqual(latestRestored.selectedFaceIds, [tFace.id]);
  assert.equal(history.canUndo, false);

  history.redo();
  assert.equal(obj.mesh!.faceCount, 10);
  assert.ok(obj.mesh!.localBounds.maxY > 1.95);
});

test('modeling operations accept 0.001 minimum absolute parameter values', () => {
  // Extrude +/-0.001
  const cEx = createCubeMesh(2);
  const sEx = createSelectionState(1);
  sEx.mode = 'face';
  const top = Array.from(cEx.faces.values()).find((f) => f.normal.y > 0.9)!;
  sEx.selectedFaceIds.add(top.id);
  const rEx = extrudeSelection(cEx, sEx, 0.001);
  assert.equal(rEx.applied, true);
  assert.ok(Math.abs(cEx.localBounds.maxY - 1.001) < 1e-4);

  const cExNeg = createCubeMesh(2);
  const sExNeg = createSelectionState(1);
  sExNeg.mode = 'face';
  const topNeg = Array.from(cExNeg.faces.values()).find((f) => f.normal.y > 0.9)!;
  sExNeg.selectedFaceIds.add(topNeg.id);
  const rExNeg = extrudeSelection(cExNeg, sExNeg, -0.001);
  assert.equal(rExNeg.applied, true);
  assert.equal(cExNeg.validate().valid, true);

  // Inset 0.001
  const cIn = createCubeMesh(2);
  const sIn = createSelectionState(1);
  sIn.mode = 'face';
  sIn.selectedFaceIds.add(Array.from(cIn.faces.values())[0].id);
  assert.equal(insetSelection(cIn, sIn, 0.001).applied, true);
  assert.equal(cIn.validate().valid, true);

  // Bevel 0.001
  const cBv = createCubeMesh(2);
  const sBv = createSelectionState(1);
  sBv.mode = 'edge';
  sBv.selectedEdgeIds.add(Array.from(cBv.edges.keys())[0]);
  assert.equal(bevelSelection(cBv, sBv, 0.001).applied, true);
  assert.equal(cBv.validate().valid, true);

  // Loop cut 0.001
  const cLc = createCubeMesh(2);
  const sLc = createSelectionState(1);
  sLc.mode = 'edge';
  sLc.selectedEdgeIds.add(Array.from(cLc.edges.keys())[0]);
  assert.equal(loopCutSelection(cLc, sLc, 0.001).applied, true);
  assert.equal(cLc.validate().valid, true);
});

test('occlusion-aware picking rejects hidden elements behind same mesh or blocking object', () => {
  const scene = new SceneGraph();
  const frontBlocker = scene.createPrimitiveObject('cube', [0, 0, 2]);
  const targetCube = scene.createPrimitiveObject('cube', [0, 0, -2]);
  scene.addObject(frontBlocker);
  scene.addObject(targetCube);
  scene.updateWorldMatrices();

  const camPos = vec3(0, 0, 10);
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, camPos, vec3(0, 0, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);

  // 1. Target cube corner behind frontBlocker is occluded and must NOT be picked
  const occludedCorner = vec3(0.4, 0.4, -1.2);
  const projOccluded = projectWorldPoint(occludedCorner, vp, 1280, 720);
  const rayOccluded = screenPointToWorldRay(projOccluded.x, projOccluded.y, 1280, 720, vp);
  const blockedPick = pickMeshElement(
    targetCube,
    'vertex',
    rayOccluded,
    projOccluded.x,
    projOccluded.y,
    1280,
    720,
    vp,
    30,
    scene,
  );
  assert.equal(blockedPick, null, 'Occluded vertex behind another object must not be picked');

  const blockedFace = pickMeshElement(
    targetCube,
    'face',
    rayOccluded,
    projOccluded.x,
    projOccluded.y,
    1280,
    720,
    vp,
    30,
    scene,
  );
  assert.equal(blockedFace, null, 'Occluded face behind another object must not be picked');

  // 2. Back vertex of frontBlocker itself (-0.8, -0.8, 1.2) is occluded by frontBlocker's front face
  const backVertex = Array.from(frontBlocker.mesh!.vertices.values()).find(
    (v) => v.x < 0 && v.y < 0 && v.z < 0,
  )!;
  const backWorld = vec3(backVertex.x, backVertex.y, 2 + backVertex.z);
  const projBack = projectWorldPoint(backWorld, vp, 1280, 720);
  const rayBack = screenPointToWorldRay(projBack.x, projBack.y, 1280, 720, vp);
  // Pick with tiny radius directly over the occluded back vertex (avoid catching a side corner)
  const selfOccludedPick = pickMeshElement(
    frontBlocker,
    'vertex',
    rayBack,
    projBack.x,
    projBack.y,
    1280,
    720,
    vp,
    8,
    scene,
  );
  assert.notEqual(selfOccludedPick?.elementId, backVertex.id);
});

test('AutoCAD-style Window (L->R) vs Crossing (R->L) box selection excludes hidden back geometry', () => {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0]);
  scene.addObject(cube);
  scene.updateWorldMatrices();

  // Camera slightly off-center looking straight at cube front-right-top
  const camPos = vec3(3.2, 2.4, 5.2);
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, camPos, vec3(0, 0, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);

  // Entire cube has 8 vertices; only 7 are visible from (3.2, 2.4, 5.2) — back (-0.8, -0.8, -0.8) is hidden!
  const fullBoxWindow = pickElementsInBox(
    scene,
    cube.id,
    'vertex',
    100,
    50,
    1180,
    670,
    1280,
    720,
    vp,
    camPos,
  );
  assert.equal(fullBoxWindow.elementIds.length, 7, 'Hidden back vertex must be excluded');
  const hiddenBackVert = Array.from(cube.mesh!.vertices.values()).find(
    (v) => v.x < 0 && v.y < 0 && v.z < 0,
  )!;
  assert.equal(fullBoxWindow.elementIds.includes(hiddenBackVert.id), false);

  // Small box around front center (0,0,0) covering edges only partially:
  // Left->Right (Window) selects 0 edges (no edge fits completely inside tiny center box),
  // Right->Left (Crossing) selects the visible faces/edges that cross the box!
  const center = projectWorldPoint(vec3(0.4, 0.3, 0.8), vp, 1280, 720);
  const windowEdges = pickElementsInBox(
    scene,
    cube.id,
    'edge',
    center.x - 12,
    center.y - 12,
    center.x + 12,
    center.y + 12,
    1280,
    720,
    vp,
    camPos,
  );
  assert.equal(windowEdges.elementIds.length, 0);

  const crossingFaces = pickElementsInBox(
    scene,
    cube.id,
    'face',
    center.x + 12,
    center.y - 12,
    center.x - 12,
    center.y + 12,
    1280,
    720,
    vp,
    camPos,
  );
  assert.ok(crossingFaces.elementIds.length >= 1, 'Crossing box should pick touched visible face');
});

test('closeMeshOpenings repairs deleted faces and bridges two separate flat surfaces into a closed mesh', () => {
  // 1. Cube with 1 deleted face -> closes back to 6 faces watertight
  const cube1 = createCubeMesh(2);
  const delSel1 = createSelectionState(1);
  delSel1.mode = 'face';
  delSel1.selectedFaceIds.add(Array.from(cube1.faces.values()).find((f) => f.normal.y > 0.9)!.id);
  deleteMeshSelection(cube1, delSel1);
  assert.equal(cube1.faceCount, 5);
  assert.ok(countOpenBoundaryEdges(cube1) > 0);

  const close1 = closeMeshOpenings(cube1);
  assert.equal(close1.applied, true);
  assert.equal(cube1.faceCount, 6);
  assert.equal(countOpenBoundaryEdges(cube1), 0);
  assert.equal(cube1.validate().valid, true);

  // 2. Cube with 2 opposite deleted faces -> closes back to 6 faces watertight
  const cube2 = createCubeMesh(2);
  const delSel2 = createSelectionState(1);
  delSel2.mode = 'face';
  delSel2.selectedFaceIds.add(Array.from(cube2.faces.values()).find((f) => f.normal.y > 0.9)!.id);
  delSel2.selectedFaceIds.add(Array.from(cube2.faces.values()).find((f) => f.normal.y < -0.9)!.id);
  deleteMeshSelection(cube2, delSel2);
  assert.equal(cube2.faceCount, 4);

  const close2 = closeMeshOpenings(cube2);
  assert.equal(close2.applied, true);
  assert.equal(cube2.faceCount, 6);
  assert.equal(countOpenBoundaryEdges(cube2), 0);
  assert.equal(cube2.validate().valid, true);

  // 3. Object created from two separate flat planes (same +Y normal) bridges into closed 6-face box
  const shells = new HalfEdgeMesh();
  const b0 = shells.addVertex(-1, -0.8, -1);
  const b1 = shells.addVertex(-1, -0.8, 1);
  const b2 = shells.addVertex(1, -0.8, 1);
  const b3 = shells.addVertex(1, -0.8, -1);
  shells.addFace([b0.id, b1.id, b2.id, b3.id]);

  const t0 = shells.addVertex(-1, 0.8, -1);
  const t1 = shells.addVertex(-1, 0.8, 1);
  const t2 = shells.addVertex(1, 0.8, 1);
  const t3 = shells.addVertex(1, 0.8, -1);
  shells.addFace([t0.id, t1.id, t2.id, t3.id]);

  const closeShells = closeMeshOpenings(shells);
  assert.equal(closeShells.applied, true);
  assert.equal(shells.faceCount, 6);
  assert.equal(countOpenBoundaryEdges(shells), 0);
  const shellVal = shells.validate();
  assert.equal(shellVal.valid, true, shellVal.errors.join('\n'));
  for (const face of shells.faces.values()) {
    const verts = shells.getFaceVertices(face.id);
    const cx = verts.reduce((s, v) => s + v.x, 0) / verts.length;
    const cy = verts.reduce((s, v) => s + v.y, 0) / verts.length;
    const cz = verts.reduce((s, v) => s + v.z, 0) / verts.length;
    const dot = cx * face.normal.x + cy * face.normal.y + cz * face.normal.z;
    assert.ok(dot > 0, `Bridged face ${face.id} has inward normal (dot=${dot})`);
  }
});

test('AutoCAD/ArchiCAD snapping quantizes grid, angle, scale steps and finds visible OSNAP targets', () => {
  // 1. Grid, angle, and scale step quantization
  assert.equal(snapScalarToStep(1.24, 0.5), 1.0);
  assert.equal(snapScalarToStep(1.26, 0.5), 1.5);
  assert.equal(snapScalarToStep(0.0024, 0.001), 0.002);

  const snappedVec = snapVec3ToGrid(vec3(0.49, -0.76, 1.12), 0.5);
  assert.deepEqual(snappedVec, { x: 0.5, y: -1.0, z: 1.0 });

  const snappedAngle = snapAngleDeltaRadians((19 * Math.PI) / 180, 15);
  assert.ok(Math.abs(snappedAngle - (15 * Math.PI) / 180) < 1e-6);

  const snappedFactor = snapScaleFactor(1.0, 1.24, 0.25);
  assert.ok(Math.abs(snappedFactor - 1.25) < 1e-6);

  // 2. Scene geometry OSNAP (vertex, midpoint, center, nearest edge, face surface)
  const scene = new SceneGraph();
  const cubeTarget = scene.createPrimitiveObject('cube', [3, 0, 0]); // half=0.8 -> X in [2.2, 3.8], Y,Z in [-0.8, 0.8]
  const cubeDragged = scene.createPrimitiveObject('cube', [0, 0, 0]);
  scene.addObject(cubeTarget);
  scene.addObject(cubeDragged);
  scene.updateWorldMatrices();

  const camPos = vec3(3, 2.5, 6);
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, camPos, vec3(2, 0, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);

  const baseTypes: SnapTypesMap = {
    vertex: false,
    midpoint: false,
    center: false,
    edge: false,
    face: false,
    grid: false,
  };

  // Vertex snap on front-top-right corner (3.8, 0.8, 0.8)
  const cornerWorld = vec3(3.8, 0.8, 0.8);
  const cornerProj = projectWorldPoint(cornerWorld, vp, 1280, 720);
  const vertSnap = findGeometrySnapTarget({
    scene,
    types: { ...baseTypes, vertex: true, midpoint: true, center: true },
    screenX: cornerProj.x + 4,
    screenY: cornerProj.y - 3,
    viewportWidth: 1280,
    viewportHeight: 720,
    viewProjectionMatrix: vp,
    cameraPosition: camPos,
    excludeObjectId: cubeDragged.id,
  });
  assert.equal(vertSnap?.kind, 'vertex');
  assert.ok(Math.abs(vertSnap!.worldPoint.x - 3.8) < 1e-4);
  assert.ok(Math.abs(vertSnap!.worldPoint.y - 0.8) < 1e-4);

  // Midpoint snap on top-front edge midpoint (3.0, 0.8, 0.8)
  const midWorld = vec3(3.0, 0.8, 0.8);
  const midProj = projectWorldPoint(midWorld, vp, 1280, 720);
  const midSnap = findGeometrySnapTarget({
    scene,
    types: { ...baseTypes, vertex: true, midpoint: true, center: true },
    screenX: midProj.x + 2,
    screenY: midProj.y + 2,
    viewportWidth: 1280,
    viewportHeight: 720,
    viewProjectionMatrix: vp,
    cameraPosition: camPos,
    excludeObjectId: cubeDragged.id,
  });
  assert.equal(midSnap?.kind, 'midpoint');
  assert.ok(Math.abs(midSnap!.worldPoint.x - 3.0) < 1e-4);
  assert.ok(Math.abs(midSnap!.worldPoint.y - 0.8) < 1e-4);

  // Center snap on front face centroid (3.0, 0.0, 0.8)
  const faceCenterWorld = vec3(3.0, 0.0, 0.8);
  const faceCenterProj = projectWorldPoint(faceCenterWorld, vp, 1280, 720);
  const centerSnap = findGeometrySnapTarget({
    scene,
    types: { ...baseTypes, center: true },
    screenX: faceCenterProj.x,
    screenY: faceCenterProj.y,
    viewportWidth: 1280,
    viewportHeight: 720,
    viewProjectionMatrix: vp,
    cameraPosition: camPos,
    excludeObjectId: cubeDragged.id,
  });
  assert.equal(centerSnap?.kind, 'center');

  // Face surface snap
  const surfSnap = findGeometrySnapTarget({
    scene,
    types: { ...baseTypes, face: true },
    screenX: faceCenterProj.x + 12,
    screenY: faceCenterProj.y + 10,
    viewportWidth: 1280,
    viewportHeight: 720,
    viewProjectionMatrix: vp,
    cameraPosition: camPos,
    excludeObjectId: cubeDragged.id,
  });
  assert.equal(surfSnap?.kind, 'face');
  assert.ok(Math.abs(surfSnap!.worldPoint.z - 0.8) < 1e-3);

  // Occluded back corner (2.2, -0.8, -0.8) must NOT be snapped when behind cubeTarget
  const hiddenBackWorld = vec3(3.0, 0.0, -0.8);
  const hiddenProj = projectWorldPoint(hiddenBackWorld, vp, 1280, 720);
  const hiddenCenterSnap = findGeometrySnapTarget({
    scene,
    types: { ...baseTypes, center: true },
    screenX: hiddenProj.x,
    screenY: hiddenProj.y,
    viewportWidth: 1280,
    viewportHeight: 720,
    viewProjectionMatrix: vp,
    cameraPosition: camPos,
    excludeObjectId: cubeDragged.id,
    snapRadiusPx: 15,
  });
  // If anything hits within 15px, it must be on the front surface, NEVER z = -0.8
  if (hiddenCenterSnap) {
    assert.ok(hiddenCenterSnap.worldPoint.z > -0.5);
  }

  // Axis-constrained delta only moves along requested axis
  const axisDelta = computeAxisConstrainedSnapDelta(
    vec3(0, 0, 0),
    vec3(3.8, 0.8, 0.8),
    vec3(1, 0, 0),
  );
  assert.deepEqual(axisDelta, { x: 3.8, y: 0, z: 0 });
});

test('primitive default dialog params use size 1 and Rename/Material/Params commands undo cleanly', () => {
  const cubeDef = getDefaultPrimitiveParams('cube');
  assert.equal(cubeDef.type, 'cube');
  if (cubeDef.type === 'cube') {
    assert.equal(cubeDef.width, 1);
    assert.equal(cubeDef.height, 1);
    assert.equal(cubeDef.depth, 1);
  }
  const sphereDef = getDefaultPrimitiveParams('sphere');
  if (sphereDef.type === 'sphere') assert.equal(sphereDef.radius, 1);
  const cylDef = getDefaultPrimitiveParams('cylinder');
  if (cylDef.type === 'cylinder') {
    assert.equal(cylDef.radius, 1);
    assert.equal(cylDef.height, 1);
  }
  const planeDef = getDefaultPrimitiveParams('plane');
  if (planeDef.type === 'plane') {
    assert.equal(planeDef.width, 1);
    assert.equal(planeDef.depth, 1);
  }
  const torusDef = getDefaultPrimitiveParams('torus');
  if (torusDef.type === 'torus') assert.equal(torusDef.majorRadius, 1);

  const scene = new SceneGraph();
  const history = new CommandHistory(20);
  const box = scene.createPrimitiveObject('cube', [0, 0, 0], {
    name: 'Базовый куб',
    params: cubeDef,
    baseColor: [0.66, 0.69, 0.74],
    texturePreset: 'none',
  });
  history.execute(new AddObjectCommand(scene, box));

  const b1 = box.mesh!.localBounds;
  assert.ok(Math.abs(b1.maxX - b1.minX - 1) < 1e-5);
  assert.ok(Math.abs(b1.maxY - b1.minY - 1) < 1e-5);

  // Rename command
  history.execute(new RenameObjectCommand(scene, box.id, 'Опора'));
  assert.equal(box.name, 'Опора');
  history.undo();
  assert.equal(box.name, 'Базовый куб');
  history.redo();
  assert.equal(box.name, 'Опора');

  // Material + texture command
  const nextMat = cloneMaterial(box.material);
  nextMat.baseColor = [0.78, 0.45, 0.34];
  nextMat.texturePreset = 'wood';
  nextMat.textureScale = 2.5;
  history.execute(new UpdateObjectMaterialCommand(scene, box.id, nextMat));
  assert.equal(box.material.texturePreset, 'wood');
  assert.equal(box.material.textureScale, 2.5);
  history.undo();
  assert.equal(box.material.texturePreset, 'none');

  // Params rebuild command
  history.execute(
    new UpdateObjectParamsCommand(scene, box.id, {
      type: 'cube',
      width: 3,
      height: 2,
      depth: 1.5,
    }),
  );
  const b2 = box.mesh!.localBounds;
  assert.ok(Math.abs(b2.maxX - b2.minX - 3) < 1e-5);
  assert.ok(Math.abs(b2.maxY - b2.minY - 2) < 1e-5);
  assert.ok(Math.abs(b2.maxZ - b2.minZ - 1.5) < 1e-5);
  history.undo();
  const b3 = box.mesh!.localBounds;
  assert.ok(Math.abs(b3.maxX - b3.minX - 1) < 1e-5);
});

test('CreateGroupCommand & UngroupCommand preserve world transforms, visibility, snap exclusion, and rigid move pivot', () => {
  const scene = new SceneGraph();
  const history = new CommandHistory(20);

  const a = scene.createPrimitiveObject('cube', [-2, 0, 0]);
  const b = scene.createPrimitiveObject('sphere', [2, 0, 0]);
  const c = scene.createPrimitiveObject('cube', [6, 0, 0]);
  history.execute(new AddObjectCommand(scene, a));
  history.execute(new AddObjectCommand(scene, b));
  history.execute(new AddObjectCommand(scene, c));
  scene.updateWorldMatrices();

  const grpCmd = new CreateGroupCommand(scene, 'Пара фигур', [a.id, b.id]);
  history.execute(grpCmd);
  const grp = scene.getObject(grpCmd.groupId)!;
  assert.equal(grp.isGroup, true);
  assert.equal(grp.children.length, 2);
  // Centroid of (-2,0,0) and (2,0,0) is (0,0,0)
  assert.ok(Math.abs(grp.transform.position.x) < 1e-5);
  assert.ok(Math.abs(a.transform.worldMatrix[12] - -2) < 1e-5);
  assert.ok(Math.abs(b.transform.worldMatrix[12] - 2) < 1e-5);

  // Hiding group hides descendants effectively
  history.execute(new ToggleVisibilityCommand(scene, grp.id, false));
  assert.equal(a.isEffectivelyVisible(), false);
  assert.equal(b.isEffectivelyVisible(), false);
  assert.equal(c.isEffectivelyVisible(), true);
  history.undo();
  assert.equal(a.isEffectivelyVisible(), true);

  // Move group rigidly -> children move together
  const beforeGrp = {
    position: { ...grp.transform.position },
    rotation: { ...grp.transform.rotation },
    scale: { ...grp.transform.scale },
  };
  const afterGrp = {
    position: vec3(0, 3, 0),
    rotation: { ...grp.transform.rotation },
    scale: { ...grp.transform.scale },
  };
  history.execute(new TransformObjectCommand(scene, grp.id, beforeGrp, afterGrp, 'Перемещение'));
  scene.updateWorldMatrices();
  assert.ok(Math.abs(a.transform.worldMatrix[13] - 3) < 1e-5);
  assert.ok(Math.abs(b.transform.worldMatrix[13] - 3) < 1e-5);

  // Snap exclusion skips group descendants when dragging the group
  const camPos = vec3(-2, 3, 6);
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, camPos, vec3(0, 3, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);
  const aProj = projectWorldPoint(vec3(-2, 3, 0.8), vp, 1280, 720);
  const selfSnap = findGeometrySnapTarget({
    scene,
    types: { vertex: true, midpoint: false, center: false, edge: false, face: false, grid: false },
    screenX: aProj.x,
    screenY: aProj.y,
    viewportWidth: 1280,
    viewportHeight: 720,
    viewProjectionMatrix: vp,
    cameraPosition: camPos,
    excludeObjectId: grp.id,
  });
  assert.equal(selfSnap, null, 'Group descendants must be excluded from snapping while dragging group');

  // Rigid whole-object move pivot fallback in sub-element mode returns object origin even with 0 selected faces
  const selSub = createSelectionState(a.id);
  selSub.mode = 'face';
  assert.equal(computeSelectionWorldPivot(a.mesh, a.transform.worldMatrix, selSub, false), null);
  const rigidPivot = computeSelectionWorldPivot(a.mesh, a.transform.worldMatrix, selSub, true)!;
  assert.ok(Math.abs(rigidPivot.x - -2) < 1e-5);
  assert.ok(Math.abs(rigidPivot.y - 3) < 1e-5);

  // Ungroup preserves moved world positions (-2, 3, 0) & (2, 3, 0)
  history.execute(new UngroupCommand(scene, grp.id));
  scene.updateWorldMatrices();
  assert.equal(scene.getObject(grp.id), undefined);
  assert.equal(a.parent?.id, 0);
  assert.ok(Math.abs(a.transform.position.y - 3) < 1e-5);
  assert.ok(Math.abs(b.transform.position.y - 3) < 1e-5);

  history.undo();
  assert.equal(scene.getObject(grp.id)?.children.length, 2);
});

test('primitive default dialog params use size 1 and Rename/Material/Params commands undo cleanly', () => {
  const cubeDef = getDefaultPrimitiveParams('cube');
  assert.equal(cubeDef.type, 'cube');
  if (cubeDef.type === 'cube') {
    assert.equal(cubeDef.width, 1);
    assert.equal(cubeDef.height, 1);
    assert.equal(cubeDef.depth, 1);
  }
  const sphereDef = getDefaultPrimitiveParams('sphere');
  if (sphereDef.type === 'sphere') assert.equal(sphereDef.radius, 1);
  const cylDef = getDefaultPrimitiveParams('cylinder');
  if (cylDef.type === 'cylinder') {
    assert.equal(cylDef.radius, 1);
    assert.equal(cylDef.height, 1);
  }
  const planeDef = getDefaultPrimitiveParams('plane');
  if (planeDef.type === 'plane') {
    assert.equal(planeDef.width, 1);
    assert.equal(planeDef.depth, 1);
  }
  const torusDef = getDefaultPrimitiveParams('torus');
  if (torusDef.type === 'torus') assert.equal(torusDef.majorRadius, 1);

  const scene = new SceneGraph();
  const history = new CommandHistory(20);
  const box = scene.createPrimitiveObject('cube', [0, 0, 0], {
    name: 'Базовый куб',
    params: cubeDef,
    baseColor: [0.66, 0.69, 0.74],
    texturePreset: 'none',
  });
  history.execute(new AddObjectCommand(scene, box));

  const b1 = box.mesh!.localBounds;
  assert.ok(Math.abs(b1.maxX - b1.minX - 1) < 1e-5);
  assert.ok(Math.abs(b1.maxY - b1.minY - 1) < 1e-5);

  // Rename command
  history.execute(new RenameObjectCommand(scene, box.id, 'Опора'));
  assert.equal(box.name, 'Опора');
  history.undo();
  assert.equal(box.name, 'Базовый куб');
  history.redo();
  assert.equal(box.name, 'Опора');

  // Material + texture command
  const nextMat = cloneMaterial(box.material);
  nextMat.baseColor = [0.78, 0.45, 0.34];
  nextMat.texturePreset = 'wood';
  nextMat.textureScale = 2.5;
  history.execute(new UpdateObjectMaterialCommand(scene, box.id, nextMat));
  assert.equal(box.material.texturePreset, 'wood');
  assert.equal(box.material.textureScale, 2.5);
  history.undo();
  assert.equal(box.material.texturePreset, 'none');

  // Params rebuild command
  history.execute(
    new UpdateObjectParamsCommand(scene, box.id, {
      type: 'cube',
      width: 3,
      height: 2,
      depth: 1.5,
    }),
  );
  const b2 = box.mesh!.localBounds;
  assert.ok(Math.abs(b2.maxX - b2.minX - 3) < 1e-5);
  assert.ok(Math.abs(b2.maxY - b2.minY - 2) < 1e-5);
  assert.ok(Math.abs(b2.maxZ - b2.minZ - 1.5) < 1e-5);
  history.undo();
  const b3 = box.mesh!.localBounds;
  assert.ok(Math.abs(b3.maxX - b3.minX - 1) < 1e-5);
});

test('CreateGroupCommand & UngroupCommand preserve world transforms, visibility, snap exclusion, and rigid move pivot', () => {
  const scene = new SceneGraph();
  const history = new CommandHistory(20);

  const a = scene.createPrimitiveObject('cube', [-2, 0, 0]);
  const b = scene.createPrimitiveObject('sphere', [2, 0, 0]);
  const c = scene.createPrimitiveObject('cube', [6, 0, 0]);
  history.execute(new AddObjectCommand(scene, a));
  history.execute(new AddObjectCommand(scene, b));
  history.execute(new AddObjectCommand(scene, c));
  scene.updateWorldMatrices();

  const grpCmd = new CreateGroupCommand(scene, 'Пара фигур', [a.id, b.id]);
  history.execute(grpCmd);
  const grp = scene.getObject(grpCmd.groupId)!;
  assert.equal(grp.isGroup, true);
  assert.equal(grp.children.length, 2);
  // Centroid of (-2,0,0) and (2,0,0) is (0,0,0)
  assert.ok(Math.abs(grp.transform.position.x) < 1e-5);
  assert.ok(Math.abs(a.transform.worldMatrix[12] - -2) < 1e-5);
  assert.ok(Math.abs(b.transform.worldMatrix[12] - 2) < 1e-5);

  // Hiding group hides descendants effectively
  history.execute(new ToggleVisibilityCommand(scene, grp.id, false));
  assert.equal(a.isEffectivelyVisible(), false);
  assert.equal(b.isEffectivelyVisible(), false);
  assert.equal(c.isEffectivelyVisible(), true);
  history.undo();
  assert.equal(a.isEffectivelyVisible(), true);

  // Move group rigidly -> children move together
  const beforeGrp = {
    position: { ...grp.transform.position },
    rotation: { ...grp.transform.rotation },
    scale: { ...grp.transform.scale },
  };
  const afterGrp = {
    position: vec3(0, 3, 0),
    rotation: { ...grp.transform.rotation },
    scale: { ...grp.transform.scale },
  };
  history.execute(new TransformObjectCommand(scene, grp.id, beforeGrp, afterGrp, 'Перемещение'));
  scene.updateWorldMatrices();
  assert.ok(Math.abs(a.transform.worldMatrix[13] - 3) < 1e-5);
  assert.ok(Math.abs(b.transform.worldMatrix[13] - 3) < 1e-5);

  // Snap exclusion skips group descendants when dragging the group
  const camPos = vec3(-2, 3, 6);
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAt(view, camPos, vec3(0, 3, 0), vec3(0, 1, 0));
  mat4Perspective(proj, Math.PI / 4, 16 / 9, 0.1, 100);
  mat4Multiply(vp, proj, view);
  const aProj = projectWorldPoint(vec3(-2, 3, 0.8), vp, 1280, 720);
  const selfSnap = findGeometrySnapTarget({
    scene,
    types: { vertex: true, midpoint: false, center: false, edge: false, face: false, grid: false },
    screenX: aProj.x,
    screenY: aProj.y,
    viewportWidth: 1280,
    viewportHeight: 720,
    viewProjectionMatrix: vp,
    cameraPosition: camPos,
    excludeObjectId: grp.id,
  });
  assert.equal(selfSnap, null, 'Group descendants must be excluded from snapping while dragging group');

  // Rigid whole-object move pivot fallback in sub-element mode returns object origin even with 0 selected faces
  const selSub = createSelectionState(a.id);
  selSub.mode = 'face';
  assert.equal(computeSelectionWorldPivot(a.mesh, a.transform.worldMatrix, selSub, false), null);
  const rigidPivot = computeSelectionWorldPivot(a.mesh, a.transform.worldMatrix, selSub, true)!;
  assert.ok(Math.abs(rigidPivot.x - -2) < 1e-5);
  assert.ok(Math.abs(rigidPivot.y - 3) < 1e-5);

  // Ungroup preserves moved world positions (-2, 3, 0) & (2, 3, 0)
  history.execute(new UngroupCommand(scene, grp.id));
  scene.updateWorldMatrices();
  assert.equal(scene.getObject(grp.id), undefined);
  assert.equal(a.parent?.id, 0);
  assert.ok(Math.abs(a.transform.position.y - 3) < 1e-5);
  assert.ok(Math.abs(b.transform.position.y - 3) < 1e-5);

  history.undo();
  assert.equal(scene.getObject(grp.id)?.children.length, 2);
});

test('CAD view presets, mat4Ortho projection, and safe top/bottom view angles', () => {
  assert.equal(VIEW_PRESETS.length, 4);
  assert.deepEqual(
    VIEW_PRESETS.map((p) => p.id),
    ['perspective', 'top', 'front', 'right'],
  );
  const top = getViewPresetInfo('top');
  const front = getViewPresetInfo('front');
  const persp = getViewPresetInfo('perspective');
  assert.equal(top.projection, 'ortho');
  assert.equal(front.projection, 'ortho');
  assert.equal(persp.projection, 'perspective');

  // Verify mat4Ortho maps corners cleanly to NDC [-1, 1]
  const ortho = mat4Ortho(mat4Create(), -4, 4, -2, 2, -10, 10);
  const pMin = mat4TransformPoint(vec3(), ortho, vec3(-4, -2, 10));
  const pMax = mat4TransformPoint(vec3(), ortho, vec3(4, 2, -10));
  assert.ok(Math.abs(pMin.x - -1) < 1e-5);
  assert.ok(Math.abs(pMin.y - -1) < 1e-5);
  assert.ok(Math.abs(pMin.z - -1) < 1e-5);
  assert.ok(Math.abs(pMax.x - 1) < 1e-5);
  assert.ok(Math.abs(pMax.y - 1) < 1e-5);
  assert.ok(Math.abs(pMax.z - 1) < 1e-5);

  // Aligning to +Y normal yields valid finite yaw/pitch
  const angles = computeViewAnglesForNormal(vec3(0, 1, 0));
  assert.ok(Number.isFinite(angles.yaw));
  assert.ok(Number.isFinite(angles.pitch));
  assert.ok(Math.abs(angles.pitch - Math.PI * 0.4999) < 1e-4);
});

test('section plane math, screen-line cut creation, clip-aware picking, and object center computation', () => {
  let sp = createDefaultSectionPlane();
  assert.equal(getEffectiveClipPlane(sp), null);

  sp = { ...sp, enabled: true };
  sp = setSectionOffset(sp, 0.25);
  const clip = getEffectiveClipPlane(sp)!;
  assert.ok(Math.abs(clip.normal.x - 1) < 1e-5);
  assert.ok(Math.abs(clip.offset - 0.25) < 1e-5);

  assert.equal(isPointClippedByPlane(clip, vec3(0.5, 0, 0)), true);
  assert.equal(isPointClippedByPlane(clip, vec3(0.1, 0, 0)), false);

  // Flip reverses half-space
  const flipped = flipSectionPlane(sp);
  const fClip = getEffectiveClipPlane(flipped)!;
  assert.ok(Math.abs(fClip.normal.x - -1) < 1e-5);
  assert.equal(isPointClippedByPlane(fClip, vec3(0.5, 0, 0)), false);
  assert.equal(isPointClippedByPlane(fClip, vec3(0.1, 0, 0)), true);

  // Tilt angles normalize properly
  const tilted = setSectionTiltAngles(sp, 45, 30);
  const tClip = getEffectiveClipPlane(tilted)!;
  assert.equal(tilted.axis, 'custom');
  assert.ok(Math.abs(Math.hypot(tClip.normal.x, tClip.normal.y, tClip.normal.z) - 1) < 1e-5);

  // Ray clipping range along -X from x=5 into plane x <= 0.25
  const range = clipRayToKeepHalfSpace(
    { origin: vec3(5, 0, 0), direction: vec3(-1, 0, 0) },
    clip,
  )!;
  assert.ok(Math.abs(range[0] - 4.75) < 1e-5);

  // Screen-line cut creates plane perpendicular to both cut line & camera forward
  const created = createSectionPlaneFromScreenLine(
    createDefaultSectionPlane(),
    { origin: vec3(-2, 0, 5), direction: vec3(0, 0, -1) },
    { origin: vec3(2, 0, 5), direction: vec3(0, 0, -1) },
    vec3(0, 0, -1),
    vec3(0, 0, 0),
  )!;
  assert.equal(created.enabled, true);
  assert.equal(created.axis, 'custom');
  assert.ok(Math.abs(created.point.x) < 1e-5);
  assert.ok(Math.abs(Math.abs(created.normal.y) - 1) < 1e-5);

  // Clip-aware object picking: front cube at z=2 clipped away exposes back cube at z=-2
  const scene = new SceneGraph();
  const frontCube = scene.createPrimitiveObject('cube', [0, 0, 2]);
  const backCube = scene.createPrimitiveObject('cube', [0, 0, -2]);
  scene.addObject(frontCube);
  scene.addObject(backCube);
  scene.updateWorldMatrices();

  const ray = { origin: vec3(0, 0, 10), direction: vec3(0, 0, -1) };
  assert.equal(pickSceneObject(scene, ray)?.objectId, frontCube.id);
  const clipFront = { normal: vec3(0, 0, 1), offset: 0 }; // keep z <= 0
  assert.equal(pickSceneObject(scene, ray, Infinity, clipFront)?.objectId, backCube.id);

  // World geometric center helper returns translated center & positive radius
  const info = computeObjectWorldCenterAndRadius(backCube)!;
  assert.ok(Math.abs(info.center.x - 0) < 1e-5);
  assert.ok(Math.abs(info.center.y - 0) < 1e-5);
  assert.ok(Math.abs(info.center.z - -2) < 1e-5);
  assert.ok(info.radius > 0.8);
});

test('ortho single-drag pan rule, two-finger view swipe, cycling, and active view badge labels', () => {
  // Single-finger drag pans in all ortho views EXCEPT 3D ortho
  assert.equal(shouldSingleDragPanInView('perspective', 'perspective'), false);
  assert.equal(shouldSingleDragPanInView('perspective', 'ortho'), false);
  assert.equal(shouldSingleDragPanInView('top', 'ortho'), true);
  assert.equal(shouldSingleDragPanInView('front', 'ortho'), true);
  assert.equal(shouldSingleDragPanInView('right', 'ortho'), true);
  assert.equal(shouldSingleDragPanInView('section', 'ortho'), true);
  assert.equal(shouldSingleDragPanInView('top', 'perspective'), false);

  // Two-finger view swipe is disabled in 3D perspective and 3D ortho (only pans/zooms)
  assert.equal(shouldAllowTwoFingerViewSwipe('perspective', 'perspective'), false);
  assert.equal(shouldAllowTwoFingerViewSwipe('perspective', 'ortho'), false);
  assert.equal(shouldAllowTwoFingerViewSwipe(null, 'ortho'), false);
  assert.equal(shouldAllowTwoFingerViewSwipe('top', 'ortho'), true);
  assert.equal(shouldAllowTwoFingerViewSwipe('front', 'ortho'), true);
  assert.equal(shouldAllowTwoFingerViewSwipe('right', 'ortho'), true);
  assert.equal(shouldAllowTwoFingerViewSwipe('section', 'ortho'), true);
  assert.equal(shouldAllowTwoFingerViewSwipe('top', 'perspective'), false);

  // Cyclic view switching
  assert.equal(cycleViewPreset('perspective', 'next'), 'top');
  assert.equal(cycleViewPreset('top', 'next'), 'front');
  assert.equal(cycleViewPreset('front', 'next'), 'right');
  assert.equal(cycleViewPreset('right', 'next'), 'perspective');

  assert.equal(cycleViewPreset('perspective', 'prev'), 'right');
  assert.equal(cycleViewPreset('right', 'prev'), 'front');
  assert.equal(cycleViewPreset('front', 'prev'), 'top');
  assert.equal(cycleViewPreset('top', 'prev'), 'perspective');

  // Badge labels
  assert.equal(formatActiveViewLabel('perspective', 'perspective'), '3D');
  assert.equal(formatActiveViewLabel('perspective', 'ortho'), '3D · Орто');
  assert.equal(formatActiveViewLabel('top', 'ortho'), 'Сверху · Орто');
  assert.equal(formatActiveViewLabel('front', 'ortho'), 'Спереди · Орто');
  assert.equal(formatActiveViewLabel('right', 'ortho'), 'Справа · Орто');
  assert.equal(formatActiveViewLabel('section', 'ortho'), 'Плоскость · Орто');

  // Two-finger horizontal swipe detection (ignores vertical pan, pinch zoom, and tiny jitter)
  assert.equal(detectTwoFingerViewSwipe(200, 300, 110, 308, 120, 124), 'next');
  assert.equal(detectTwoFingerViewSwipe(200, 300, 290, 290, 120, 118), 'prev');
  assert.equal(detectTwoFingerViewSwipe(200, 300, 180, 410, 120, 120), null);
  assert.equal(detectTwoFingerViewSwipe(200, 300, 110, 300, 100, 165), null);
  assert.equal(detectTwoFingerViewSwipe(200, 300, 170, 302, 120, 120), null);
});


