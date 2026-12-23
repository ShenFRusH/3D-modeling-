import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUD_BLOCK_IDS,
  clampBlockPosition,
  createDefaultHudLayoutState,
  createDefaultLayoutProfile,
  getLayoutProfileKind,
  mergeStoredHudLayout,
  pixelsToPlacement,
  resetHudBlockPlacement,
  resetHudProfile,
  resolvePlacementToPixels,
  setHudBlockVisible,
  updateHudBlockPosition,
  updateHudProfileOptions,
} from '../ui/hudLayout';

test('default HUD layouts include every block ID and keep menu visible', () => {
  const state = createDefaultHudLayoutState();
  for (const kind of ['desktop', 'mobile'] as const) {
    for (const id of HUD_BLOCK_IDS) {
      assert.ok(state[kind].blocks[id], `missing ${id} in ${kind}`);
      assert.equal(state[kind].blocks[id].visible, true);
      assert.ok(state[kind].blocks[id].xNorm >= 0 && state[kind].blocks[id].xNorm <= 1);
      assert.ok(state[kind].blocks[id].yNorm >= 0 && state[kind].blocks[id].yNorm <= 1);
    }
  }
  assert.equal(getLayoutProfileKind(390), 'mobile');
  assert.equal(getLayoutProfileKind(1440), 'desktop');
});

test('clampBlockPosition and resolve/pixelsToPlacement respect safe-area insets and snap', () => {
  const insets = { top: 48, bottom: 24, left: 10, right: 10 };
  const clamped = clampBlockPosition(-50, 10, 120, 44, 390, 844, insets);
  assert.deepEqual(clamped, { x: 10, y: 48 });

  const clampedMax = clampBlockPosition(999, 999, 120, 44, 390, 844, insets);
  assert.deepEqual(clampedMax, { x: 260, y: 776 });

  const centerPx = resolvePlacementToPixels(
    { visible: true, xNorm: 0.5, yNorm: 0.5 },
    100,
    40,
    1440,
    900,
    { top: 12, bottom: 12, left: 12, right: 12 },
  );
  const backNorm = pixelsToPlacement(
    centerPx.x,
    centerPx.y,
    100,
    40,
    1440,
    900,
    { top: 12, bottom: 12, left: 12, right: 12 },
    true,
  );
  assert.equal(backNorm.xNorm, 0.5);
  assert.equal(backNorm.yNorm, 0.5);

  const edgeSnap = pixelsToPlacement(12, 12, 100, 40, 1440, 900, { top: 12, bottom: 12, left: 12, right: 12 }, true);
  assert.deepEqual(edgeSnap, { xNorm: 0, yNorm: 0 });
});

test('setHudBlockVisible refuses hiding menu block and updates removable blocks', () => {
  let state = createDefaultHudLayoutState();
  state = setHudBlockVisible(state, 'mobile', 'menu', false);
  assert.equal(state.mobile.blocks.menu.visible, true);

  state = setHudBlockVisible(state, 'mobile', 'shading', false);
  assert.equal(state.mobile.blocks.shading.visible, false);
  assert.equal(state.desktop.blocks.shading.visible, true);
});

test('mergeStoredHudLayout recovers gracefully from partial or corrupted data', () => {
  const recoveredNull = mergeStoredHudLayout(null);
  assert.deepEqual(recoveredNull, createDefaultHudLayoutState());

  const merged = mergeStoredHudLayout({
    mobile: {
      extraTopOffset: 999,
      snapToGrid: false,
      blocks: {
        menu: { visible: false, xNorm: 0.2, yNorm: 0.3 },
        outliner: { visible: false, xNorm: 1.8, yNorm: -0.5 },
        bogusBlock: { visible: false, xNorm: 0.5, yNorm: 0.5 },
      },
    },
  });

  assert.equal(merged.mobile.extraTopOffset, 120);
  assert.equal(merged.mobile.snapToGrid, false);
  // menu cannot stay hidden
  assert.equal(merged.mobile.blocks.menu.visible, true);
  assert.equal(merged.mobile.blocks.menu.xNorm, 0.2);
  assert.equal(merged.mobile.blocks.outliner.visible, false);
  assert.equal(merged.mobile.blocks.outliner.xNorm, 1);
  assert.equal(merged.mobile.blocks.outliner.yNorm, 0);
  assert.equal(merged.desktop.blocks.outliner.visible, true);
});

test('update, reset single block, and reset profile leave other profile untouched', () => {
  let state = createDefaultHudLayoutState();
  state = updateHudBlockPosition(state, 'desktop', 'primitives', 0.4, 0.6);
  state = updateHudProfileOptions(state, 'mobile', { extraTopOffset: 36, extraBottomOffset: 44 });
  state = setHudBlockVisible(state, 'desktop', 'helpers', false);

  state = resetHudBlockPlacement(state, 'desktop', 'primitives');
  const defDesktop = createDefaultLayoutProfile('desktop');
  assert.deepEqual(state.desktop.blocks.primitives, defDesktop.blocks.primitives);
  assert.equal(state.desktop.blocks.helpers.visible, false);
  assert.equal(state.mobile.extraTopOffset, 36);

  state = resetHudProfile(state, 'desktop');
  assert.equal(state.desktop.blocks.helpers.visible, true);
  assert.equal(state.mobile.extraBottomOffset, 44);
});

test('expanding a top-anchored panel keeps its top edge stationary', () => {
  const insets = { top: 8, bottom: 8, left: 8, right: 8 };
  const placement = { visible: true, xNorm: 1, yNorm: 0.075 };
  const collapsed = resolvePlacementToPixels(placement, 150, 46, 1440, 900, insets);
  const expanded = resolvePlacementToPixels(placement, 296, 480, 1440, 900, insets);
  assert.equal(collapsed.y, expanded.y);
  assert.ok(collapsed.y >= 64, `expected outliner top below 58px top bar, got ${collapsed.y}`);

  const bottomPlacement = { visible: true, xNorm: 0.5, yNorm: 1 };
  const barShort = resolvePlacementToPixels(bottomPlacement, 300, 46, 390, 844, insets);
  const barTall = resolvePlacementToPixels(bottomPlacement, 300, 96, 390, 844, insets);
  assert.equal(barShort.y + 46, barTall.y + 96);
});
