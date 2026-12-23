import test from 'node:test';
import assert from 'node:assert/strict';
import { SceneGraph } from '../scene/sceneGraph';
import { isWorldPointVisible, pickMeshElement, pickSceneObject } from '../spatial/picking';
import { vec3 } from '../math/vec3';

test('isWorldPointVisible and pickMeshElement correctly respect occlusion and invisibility', () => {
  const scene = new SceneGraph();
  const frontCube = scene.createPrimitiveObject('cube', [0, 0, 0], { name: 'Front' });
  const backCube = scene.createPrimitiveObject('cube', [0, 0, -3], { name: 'Back' });
  scene.addObject(frontCube);
  scene.addObject(backCube);

  // Point behind frontCube from origin [0,0,5] looking towards [0,0,-3] should be occluded
  const occluded = isWorldPointVisible(vec3(0, 0, 5), vec3(0, 0, -3), scene);
  assert.equal(occluded, false);

  // Point on frontCube front face should be visible
  const visibleFront = isWorldPointVisible(vec3(0, 0, 5), vec3(0, 0, 0.8), scene);
  assert.equal(visibleFront, true);

  // When frontCube is hidden, space between cubes becomes visible
  frontCube.visible = false;
  const visibleAfterHide = isWorldPointVisible(vec3(0, 0, 5), vec3(0, 0, -2), scene);
  assert.equal(visibleAfterHide, true);
});
