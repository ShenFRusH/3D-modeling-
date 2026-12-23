/**
 * Pure layout model and coordinate math for user-customizable HUD blocks.
 * Safe to import in both Vite browser bundles and Node unit tests.
 */

export type HudBlockId =
  | 'menu'
  | 'shading'
  | 'helpers'
  | 'primitives'
  | 'outliner'
  | 'selectionMode'
  | 'transformTools'
  | 'modeling'
  | 'activeViewBadge'
  | 'debugOverlay';

export type HudProfileKind = 'desktop' | 'mobile';

export interface HudInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Normalized position inside the usable viewport rectangle (after insets):
 * xNorm = 0 places the block's left edge at insets.left;
 * xNorm = 1 places the block's right edge at viewportW - insets.right.
 * Same for yNorm vertically. This keeps blocks naturally anchored on any screen size.
 */
export interface HudBlockPlacement {
  visible: boolean;
  xNorm: number;
  yNorm: number;
}

export interface HudLayoutProfile {
  blocks: Record<HudBlockId, HudBlockPlacement>;
  extraTopOffset: number;
  extraBottomOffset: number;
  snapToGrid: boolean;
}

export interface HudLayoutState {
  version: 1;
  desktop: HudLayoutProfile;
  mobile: HudLayoutProfile;
}

export interface HudBlockMeta {
  id: HudBlockId;
  label: string;
  description: string;
  /** Whether the user is allowed to remove/hide this block from the screen. */
  removable: boolean;
  /** Shown only as a preview placeholder when editing layout (unless runtime state enables it). */
  contextual?: boolean;
}

export const HUD_BLOCK_CATALOG: readonly HudBlockMeta[] = [
  {
    id: 'menu',
    label: 'Меню и отмена',
    description: 'Кнопка меню, отмена и повтор действий',
    removable: false,
  },
  {
    id: 'shading',
    label: 'Режим отображения',
    description: 'Переключатель «Сплошной» / «Каркас»',
    removable: true,
  },
  {
    id: 'helpers',
    label: 'Помощники сцены',
    description: 'Сетка, оси, виды и статистика',
    removable: true,
  },
  {
    id: 'primitives',
    label: 'Добавить объект (+)',
    description: 'Кнопка и панель создания примитивов',
    removable: true,
  },
  {
    id: 'outliner',
    label: 'Объекты',
    description: 'Дерево сцены, группы и свойства',
    removable: true,
  },
  {
    id: 'selectionMode',
    label: 'Режим выбора',
    description: 'Объект, вершины, рёбра, грани и мультивыбор',
    removable: true,
  },
  {
    id: 'transformTools',
    label: 'Инструменты трансформации',
    description: 'Перемещение, поворот, масштаб, оси и привязки',
    removable: true,
  },
  {
    id: 'modeling',
    label: 'Полигональное моделирование',
    description: 'Экструзия, инсет, фаска, петля и операции',
    removable: true,
    contextual: true,
  },
  {
    id: 'activeViewBadge',
    label: 'Подпись активного вида',
    description: 'Текущая проекция и угол камеры',
    removable: true,
  },
  {
    id: 'debugOverlay',
    label: 'Отладочная статистика',
    description: 'FPS, полигоны, draw calls',
    removable: true,
    contextual: true,
  },
] as const;

export const HUD_BLOCK_IDS: readonly HudBlockId[] = HUD_BLOCK_CATALOG.map((b) => b.id);

export const HUD_GRID_STEP_NORM = 0.025; // 2.5% grid snap
export const HUD_LAYOUT_MAX_EXTRA_OFFSET = 120;

export function getHudBlockMeta(id: HudBlockId): HudBlockMeta {
  const found = HUD_BLOCK_CATALOG.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Unknown HUD block id: ${id}`);
  }
  return found;
}

export function getLayoutProfileKind(viewportWidth: number): HudProfileKind {
  return viewportWidth < 768 ? 'mobile' : 'desktop';
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampOffset(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(HUD_LAYOUT_MAX_EXTRA_OFFSET, Math.round(value)));
}

export function createDefaultLayoutProfile(kind: HudProfileKind): HudLayoutProfile {
  if (kind === 'mobile') {
    // Carefully staggered percentages for narrow phone screens (~360-430px)
    // using top-anchor (yNorm <= 0.5) and bottom-anchor (yNorm > 0.5) math
    // so expanding panels never shift up into the top toolbar.
    return {
      extraTopOffset: 0,
      extraBottomOffset: 16,
      snapToGrid: true,
      blocks: {
        menu: { visible: true, xNorm: 0, yNorm: 0 },
        shading: { visible: true, xNorm: 0.45, yNorm: 0 },
        helpers: { visible: true, xNorm: 1, yNorm: 0 },
        primitives: { visible: true, xNorm: 0, yNorm: 0.075 },
        activeViewBadge: { visible: true, xNorm: 0.175, yNorm: 0.088 },
        outliner: { visible: true, xNorm: 1, yNorm: 0.075 },
        debugOverlay: { visible: true, xNorm: 0, yNorm: 0.15 },
        modeling: { visible: true, xNorm: 0.5, yNorm: 0.85 },
        selectionMode: { visible: true, xNorm: 0.5, yNorm: 0.925 },
        transformTools: { visible: true, xNorm: 0.5, yNorm: 1 },
      },
    };
  }

  return {
    extraTopOffset: 0,
    extraBottomOffset: 0,
    snapToGrid: true,
    blocks: {
      menu: { visible: true, xNorm: 0, yNorm: 0 },
      shading: { visible: true, xNorm: 0.5, yNorm: 0 },
      helpers: { visible: true, xNorm: 1, yNorm: 0 },
      primitives: { visible: true, xNorm: 0, yNorm: 0.075 },
      outliner: { visible: true, xNorm: 1, yNorm: 0.075 },
      activeViewBadge: { visible: true, xNorm: 1, yNorm: 1 },
      debugOverlay: { visible: true, xNorm: 0, yNorm: 1 },
      modeling: { visible: true, xNorm: 0.5, yNorm: 0.925 },
      selectionMode: { visible: true, xNorm: 0.25, yNorm: 1 },
      transformTools: { visible: true, xNorm: 0.78, yNorm: 1 },
    },
  };
}

export function createDefaultHudLayoutState(): HudLayoutState {
  return {
    version: 1,
    desktop: createDefaultLayoutProfile('desktop'),
    mobile: createDefaultLayoutProfile('mobile'),
  };
}

/**
 * Clamps a block's top-left pixel coordinates strictly inside the usable viewport rectangle.
 */
export function clampBlockPosition(
  x: number,
  y: number,
  blockWidth: number,
  blockHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  insets: HudInsets,
): { x: number; y: number } {
  const safeW = Math.max(0, blockWidth);
  const safeH = Math.max(0, blockHeight);
  const minX = insets.left;
  const minY = insets.top;
  const maxX = Math.max(minX, viewportWidth - insets.right - safeW);
  const maxY = Math.max(minY, viewportHeight - insets.bottom - safeH);

  return {
    x: Math.round(Math.max(minX, Math.min(maxX, x))),
    y: Math.round(Math.max(minY, Math.min(maxY, y))),
  };
}

/**
 * Converts a normalized block placement into absolute pixel top-left coordinates.
 * Horizontal placement interpolates across available width (pinning left at 0, center at 0.5, right at 1).
 * Vertical placement pins the TOP edge for yNorm <= 0.5 and the BOTTOM edge for yNorm > 0.5,
 * so expanding panels like «Объекты» or «+» never jump upward into the top toolbar.
 */
export function resolvePlacementToPixels(
  placement: HudBlockPlacement,
  blockWidth: number,
  blockHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  insets: HudInsets,
): { x: number; y: number } {
  const safeW = Math.max(0, blockWidth);
  const safeH = Math.max(0, blockHeight);
  const usableH = Math.max(0, viewportHeight - insets.top - insets.bottom);
  const availX = Math.max(0, viewportWidth - insets.left - insets.right - safeW);
  const ny = clamp01(placement.yNorm);

  const rawX = insets.left + clamp01(placement.xNorm) * availX;
  const rawY =
    ny <= 0.5
      ? insets.top + ny * usableH
      : viewportHeight - insets.bottom - (1 - ny) * usableH - safeH;

  return clampBlockPosition(rawX, rawY, safeW, safeH, viewportWidth, viewportHeight, insets);
}

/**
 * Converts dragged top-left pixel coordinates back into normalized [0, 1] placement.
 */
export function pixelsToPlacement(
  x: number,
  y: number,
  blockWidth: number,
  blockHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  insets: HudInsets,
  snapToGrid: boolean,
): { xNorm: number; yNorm: number } {
  const safeW = Math.max(0, blockWidth);
  const safeH = Math.max(0, blockHeight);
  const clamped = clampBlockPosition(
    x,
    y,
    safeW,
    safeH,
    viewportWidth,
    viewportHeight,
    insets,
  );
  const availX = Math.max(0, viewportWidth - insets.left - insets.right - safeW);
  const usableH = Math.max(0, viewportHeight - insets.top - insets.bottom);

  let xNorm = availX > 0.5 ? (clamped.x - insets.left) / availX : 0;

  let yNorm: number;
  const midY = insets.top + usableH * 0.5;
  if (usableH <= 0.5) {
    yNorm = 0;
  } else if (clamped.y <= midY) {
    yNorm = Math.min(0.5, (clamped.y - insets.top) / usableH);
  } else {
    const bottomDist = viewportHeight - insets.bottom - (clamped.y + safeH);
    yNorm = Math.max(0.5001, 1 - bottomDist / usableH);
  }

  if (snapToGrid) {
    // Snap cleanly to edges (0, 1), center (0.5), and 2.5% grid increments.
    xNorm = Math.round(xNorm / HUD_GRID_STEP_NORM) * HUD_GRID_STEP_NORM;
    yNorm = Math.round(yNorm / HUD_GRID_STEP_NORM) * HUD_GRID_STEP_NORM;
    if (xNorm < 0.02) xNorm = 0;
    if (xNorm > 0.98) xNorm = 1;
    if (Math.abs(xNorm - 0.5) < 0.018) xNorm = 0.5;
    if (yNorm < 0.02) yNorm = 0;
    if (yNorm > 0.98) yNorm = 1;
    if (Math.abs(yNorm - 0.5) < 0.018) yNorm = 0.5;
  }

  return {
    xNorm: Number(clamp01(xNorm).toFixed(4)),
    yNorm: Number(clamp01(yNorm).toFixed(4)),
  };
}

function mergeProfile(raw: unknown, kind: HudProfileKind): HudLayoutProfile {
  const fallback = createDefaultLayoutProfile(kind);
  if (!raw || typeof raw !== 'object') return fallback;

  const obj = raw as {
    blocks?: Record<string, unknown>;
    extraTopOffset?: unknown;
    extraBottomOffset?: unknown;
    snapToGrid?: unknown;
  };

  const blocks: Record<HudBlockId, HudBlockPlacement> = { ...fallback.blocks };
  if (obj.blocks && typeof obj.blocks === 'object') {
    for (const meta of HUD_BLOCK_CATALOG) {
      const candidate = obj.blocks[meta.id];
      if (!candidate || typeof candidate !== 'object') continue;
      const c = candidate as { visible?: unknown; xNorm?: unknown; yNorm?: unknown };
      const xNorm =
        typeof c.xNorm === 'number' && Number.isFinite(c.xNorm)
          ? clamp01(c.xNorm)
          : fallback.blocks[meta.id].xNorm;
      const yNorm =
        typeof c.yNorm === 'number' && Number.isFinite(c.yNorm)
          ? clamp01(c.yNorm)
          : fallback.blocks[meta.id].yNorm;
      const rawVisible =
        typeof c.visible === 'boolean' ? c.visible : fallback.blocks[meta.id].visible;
      blocks[meta.id] = {
        visible: meta.removable ? rawVisible : true,
        xNorm,
        yNorm,
      };
    }
  }

  return {
    blocks,
    extraTopOffset: clampOffset(obj.extraTopOffset, fallback.extraTopOffset),
    extraBottomOffset: clampOffset(obj.extraBottomOffset, fallback.extraBottomOffset),
    snapToGrid: typeof obj.snapToGrid === 'boolean' ? obj.snapToGrid : fallback.snapToGrid,
  };
}

/**
 * Safely parses and migrates persisted HUD layout data from localStorage.
 */
export function mergeStoredHudLayout(raw: unknown): HudLayoutState {
  if (!raw || typeof raw !== 'object') {
    return createDefaultHudLayoutState();
  }
  const obj = raw as { desktop?: unknown; mobile?: unknown };
  return {
    version: 1,
    desktop: mergeProfile(obj.desktop, 'desktop'),
    mobile: mergeProfile(obj.mobile, 'mobile'),
  };
}

export function setHudBlockVisible(
  state: HudLayoutState,
  kind: HudProfileKind,
  blockId: HudBlockId,
  visible: boolean,
): HudLayoutState {
  const meta = getHudBlockMeta(blockId);
  const nextVisible = meta.removable ? visible : true;
  const profile = state[kind];
  if (profile.blocks[blockId].visible === nextVisible) return state;
  return {
    ...state,
    [kind]: {
      ...profile,
      blocks: {
        ...profile.blocks,
        [blockId]: {
          ...profile.blocks[blockId],
          visible: nextVisible,
        },
      },
    },
  };
}

export function updateHudBlockPosition(
  state: HudLayoutState,
  kind: HudProfileKind,
  blockId: HudBlockId,
  xNorm: number,
  yNorm: number,
): HudLayoutState {
  const profile = state[kind];
  return {
    ...state,
    [kind]: {
      ...profile,
      blocks: {
        ...profile.blocks,
        [blockId]: {
          ...profile.blocks[blockId],
          xNorm: Number(clamp01(xNorm).toFixed(4)),
          yNorm: Number(clamp01(yNorm).toFixed(4)),
        },
      },
    },
  };
}

export function resetHudBlockPlacement(
  state: HudLayoutState,
  kind: HudProfileKind,
  blockId: HudBlockId,
): HudLayoutState {
  const def = createDefaultLayoutProfile(kind).blocks[blockId];
  const profile = state[kind];
  return {
    ...state,
    [kind]: {
      ...profile,
      blocks: {
        ...profile.blocks,
        [blockId]: { ...def },
      },
    },
  };
}

export function resetHudProfile(
  state: HudLayoutState,
  kind: HudProfileKind,
): HudLayoutState {
  return {
    ...state,
    [kind]: createDefaultLayoutProfile(kind),
  };
}

export function updateHudProfileOptions(
  state: HudLayoutState,
  kind: HudProfileKind,
  patch: Partial<Pick<HudLayoutProfile, 'extraTopOffset' | 'extraBottomOffset' | 'snapToGrid'>>,
): HudLayoutState {
  const profile = state[kind];
  return {
    ...state,
    [kind]: {
      ...profile,
      extraTopOffset:
        patch.extraTopOffset !== undefined
          ? clampOffset(patch.extraTopOffset, profile.extraTopOffset)
          : profile.extraTopOffset,
      extraBottomOffset:
        patch.extraBottomOffset !== undefined
          ? clampOffset(patch.extraBottomOffset, profile.extraBottomOffset)
          : profile.extraBottomOffset,
      snapToGrid:
        patch.snapToGrid !== undefined ? patch.snapToGrid : profile.snapToGrid,
    },
  };
}
