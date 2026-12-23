import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { GripHorizontal, X } from 'lucide-react';
import {
  clampBlockPosition,
  getHudBlockMeta,
  pixelsToPlacement,
  resolvePlacementToPixels,
  type HudBlockId,
  type HudBlockPlacement,
  type HudInsets,
} from '../core/ui/hudLayout';

export interface HudViewportMetrics {
  width: number;
  height: number;
  insets: HudInsets;
}

interface HudEditableBlockProps {
  id: HudBlockId;
  placement: HudBlockPlacement;
  viewport: HudViewportMetrics;
  editMode: boolean;
  snapToGrid: boolean;
  /** Optional override to raise z-index when a panel/popover inside this block is expanded. */
  elevated?: boolean;
  /** If true, the block stays mounted visually with a label during edit mode even if empty normally. */
  isPreview?: boolean;
  /** Called on drag end with updated normalized coordinates. */
  onMoveCommit: (id: HudBlockId, xNorm: number, yNorm: number) => void;
  /** Called when the user clicks the remove (×) button in edit mode. */
  onRemove: (id: HudBlockId) => void;
  children: ReactNode;
}

export function HudEditableBlock({
  id,
  placement,
  viewport,
  editMode,
  snapToGrid,
  elevated = false,
  isPreview = false,
  onMoveCommit,
  onRemove,
  children,
}: HudEditableBlockProps) {
  const meta = getHudBlockMeta(id);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 120, h: 44 });
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const dragStateRef = useRef<{
    pointerId: number;
    startPointerX: number;
    startPointerY: number;
    startBlockX: number;
    startBlockY: number;
    blockW: number;
    blockH: number;
  } | null>(null);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize((prev) =>
          Math.abs(prev.w - rect.width) > 0.5 || Math.abs(prev.h - rect.height) > 0.5
            ? { w: rect.width, h: rect.height }
            : prev,
        );
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [editMode, placement.visible, isPreview]);

  useEffect(() => {
    if (!editMode) {
      setDragPos(null);
      setIsHovered(false);
      dragStateRef.current = null;
    }
  }, [editMode]);

  const resolved = resolvePlacementToPixels(
    placement,
    size.w,
    size.h,
    viewport.width,
    viewport.height,
    viewport.insets,
  );
  const activePos = dragPos ?? resolved;
  const isDragging = dragPos !== null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editMode) return;
    if ((e.target as HTMLElement).closest('[data-hud-remove-btn="true"]')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const el = rootRef.current;
    const rect = el?.getBoundingClientRect();
    const bw = rect && rect.width > 0 ? rect.width : size.w;
    const bh = rect && rect.height > 0 ? rect.height : size.h;

    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startBlockX: activePos.x,
      startBlockY: activePos.y,
      blockW: bw,
      blockH: bh,
    };
    setDragPos({ x: activePos.x, y: activePos.y });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    const nextX = ds.startBlockX + (e.clientX - ds.startPointerX);
    const nextY = ds.startBlockY + (e.clientY - ds.startPointerY);
    const clamped = clampBlockPosition(
      nextX,
      nextY,
      ds.blockW,
      ds.blockH,
      viewport.width,
      viewport.height,
      viewport.insets,
    );
    setDragPos(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }

    const finalX = ds.startBlockX + (e.clientX - ds.startPointerX);
    const finalY = ds.startBlockY + (e.clientY - ds.startPointerY);
    const nextPlacement = pixelsToPlacement(
      finalX,
      finalY,
      ds.blockW,
      ds.blockH,
      viewport.width,
      viewport.height,
      viewport.insets,
      snapToGrid,
    );
    dragStateRef.current = null;
    setDragPos(null);
    onMoveCommit(id, nextPlacement.xNorm, nextPlacement.yNorm);
  };

  if (!placement.visible && !editMode) {
    return null;
  }
  if (!placement.visible) {
    return null;
  }

  const zIndexClass = isDragging
    ? 'z-[48]'
    : editMode && isHovered
      ? 'z-[45]'
      : editMode
        ? 'z-[42]'
        : elevated
          ? 'z-30'
          : 'z-20';

  const labelNearRightEdge = activePos.x > viewport.width * 0.6;
  const showLabel = isDragging || isHovered;
  const labelBelow = activePos.y < 26;
  const removeBelow = activePos.y < 14;

  return (
    <div
      ref={rootRef}
      data-testid={`hud-block-${id}`}
      data-hud-edit={editMode ? 'true' : 'false'}
      data-hud-dragging={isDragging ? 'true' : 'false'}
      style={{
        left: `${activePos.x}px`,
        top: `${activePos.y}px`,
        touchAction: editMode ? 'none' : undefined,
      }}
      className={`fixed max-w-[calc(100vw-16px)] ${zIndexClass} ${
        editMode
          ? `cursor-grab select-none rounded-xl active:cursor-grabbing ${
              isDragging
                ? 'ring-2 ring-[#e07b39] shadow-2xl shadow-black/60'
                : 'ring-1 ring-dashed ring-[#e07b39]/80'
            }`
          : ''
      }`}
    >
      <div className={editMode ? 'pointer-events-none opacity-95' : ''}>
        {children}
      </div>

      {editMode && (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerEnter={() => setIsHovered(true)}
          onPointerLeave={() => setIsHovered(false)}
          role="group"
          aria-label={`Переместить блок: ${meta.label}`}
          className={`absolute inset-0 z-10 rounded-xl transition-colors ${
            isDragging || isHovered ? 'bg-[#e07b39]/[0.12]' : 'bg-[#e07b39]/[0.05]'
          }`}
        >
          {/* Show drag label on hover/drag so resting edit view stays uncluttered */}
          {showLabel && (
            <span
              className={`pointer-events-none absolute flex items-center gap-1 whitespace-nowrap rounded border border-[#e07b39] bg-[#141518]/95 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white shadow-lg ${
                labelNearRightEdge ? 'right-0' : 'left-0'
              } ${labelBelow ? '-bottom-5' : '-top-5'}`}
            >
              <GripHorizontal className="h-2.5 w-2.5 shrink-0 text-[#f5a96b]" />
              <span>{meta.label}</span>
            </span>
          )}

          {meta.removable && (
            <button
              type="button"
              data-hud-remove-btn="true"
              data-testid={`hud-remove-${id}`}
              aria-label={`Скрыть блок: ${meta.label}`}
              title={`Убрать «${meta.label}» с экрана`}
              onClick={(e) => {
                e.stopPropagation();
                onRemove(id);
              }}
              className={`absolute right-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-white/30 bg-[#23262d]/95 text-[#f3f4f6] shadow-md transition-colors hover:border-[#ef4444] hover:bg-[#ef4444] hover:text-white ${
                removeBelow ? '-bottom-1.5' : '-top-1.5'
              }`}
            >
              <X className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
