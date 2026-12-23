import { Eye, EyeOff, Move, RotateCcw } from 'lucide-react';
import {
  HUD_BLOCK_CATALOG,
  HUD_LAYOUT_MAX_EXTRA_OFFSET,
  type HudBlockId,
  type HudLayoutProfile,
  type HudProfileKind,
} from '../core/ui/hudLayout';

export interface HudLayoutMenuViewProps {
  profileKind: HudProfileKind;
  profile: HudLayoutProfile;
  onStartEditMode: () => void;
  onToggleBlockVisible: (id: HudBlockId, visible: boolean) => void;
  onResetBlock: (id: HudBlockId) => void;
  onUpdateOptions: (
    patch: Partial<Pick<HudLayoutProfile, 'extraTopOffset' | 'extraBottomOffset' | 'snapToGrid'>>,
  ) => void;
  onResetProfile: () => void;
}

export function HudLayoutMenuView({
  profileKind,
  profile,
  onStartEditMode,
  onToggleBlockVisible,
  onResetBlock,
  onUpdateOptions,
  onResetProfile,
}: HudLayoutMenuViewProps) {
  const visibleCount = HUD_BLOCK_CATALOG.filter((b) => profile.blocks[b.id].visible).length;

  return (
    <div data-testid="menu-hud-layout-view" className="space-y-3 px-1 pt-1">
      <div className="space-y-2 rounded-xl border border-[#e07b39]/35 bg-[#e07b39]/[0.08] p-3">
        <p className="text-xs leading-snug text-[#e8eaee]">
          Передвигайте любые панели пальцем или мышью, убирайте лишнее и возвращайте нужные блоки.
        </p>
        <p className="text-[11px] text-[#f5a96b]">
          Активный профиль: {profileKind === 'mobile' ? 'мобильный экран' : 'широкий экран'} · показано {visibleCount}/{HUD_BLOCK_CATALOG.length}
        </p>
        <button
          type="button"
          data-testid="start-hud-edit-btn"
          onClick={onStartEditMode}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#e07b39] text-xs font-semibold text-[#121316] transition-colors hover:bg-[#eb8b4d]"
        >
          <Move className="h-4 w-4" />
          <span>Настроить на экране</span>
        </button>
      </div>

      {/* Safe-area offsets & snap option */}
      <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[#cfd5e0]">Привязка к сетке экрана</span>
          <button
            type="button"
            role="switch"
            aria-checked={profile.snapToGrid}
            data-testid="hud-snap-switch"
            onClick={() => onUpdateOptions({ snapToGrid: !profile.snapToGrid })}
            className={`h-7 rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
              profile.snapToGrid
                ? 'bg-[#e07b39] text-[#121316]'
                : 'bg-white/10 text-[#b7beca] hover:bg-white/15'
            }`}
          >
            {profile.snapToGrid ? 'Вкл' : 'Выкл'}
          </button>
        </div>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#cfd5e0]">Доп. отступ сверху (вырез)</span>
            <span className="font-mono-tabular text-[11px] text-[#f5a96b]">
              {profile.extraTopOffset} px
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={HUD_LAYOUT_MAX_EXTRA_OFFSET}
            step={4}
            data-testid="hud-top-offset-range"
            value={profile.extraTopOffset}
            onChange={(e) => onUpdateOptions({ extraTopOffset: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-[#e07b39]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#cfd5e0]">Доп. отступ снизу (жесты)</span>
            <span className="font-mono-tabular text-[11px] text-[#f5a96b]">
              {profile.extraBottomOffset} px
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={HUD_LAYOUT_MAX_EXTRA_OFFSET}
            step={4}
            data-testid="hud-bottom-offset-range"
            value={profile.extraBottomOffset}
            onChange={(e) => onUpdateOptions({ extraBottomOffset: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-[#e07b39]"
          />
        </label>
      </div>

      {/* Block visibility list */}
      <div className="space-y-1">
        <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[#7e8797]">
          Блоки инструментов
        </div>
        {HUD_BLOCK_CATALOG.map((meta) => {
          const placement = profile.blocks[meta.id];
          return (
            <div
              key={meta.id}
              data-testid={`hud-menu-row-${meta.id}`}
              className="flex items-center gap-1.5 rounded-lg border border-white/8 bg-white/[0.025] px-2.5 py-2"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-[#e8eaee]">{meta.label}</div>
                <div className="truncate text-[10.5px] text-[#8d96a6]">
                  {meta.removable ? meta.description : 'Обязательный блок меню'}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onResetBlock(meta.id)}
                title={`Сбросить позицию: ${meta.label}`}
                aria-label={`Сбросить позицию: ${meta.label}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9aa3b2] transition-colors hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                data-testid={`hud-toggle-${meta.id}`}
                disabled={!meta.removable}
                aria-pressed={placement.visible}
                aria-label={
                  !meta.removable
                    ? `${meta.label}: всегда виден`
                    : placement.visible
                      ? `Скрыть блок: ${meta.label}`
                      : `Показать блок: ${meta.label}`
                }
                onClick={() => onToggleBlockVisible(meta.id, !placement.visible)}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                  !meta.removable
                    ? 'cursor-not-allowed bg-white/[0.04] text-[#6d7585]'
                    : placement.visible
                      ? 'bg-[#e07b39]/22 text-[#f5a96b] hover:bg-[#e07b39]/32'
                      : 'bg-white/[0.06] text-[#8d96a6] hover:bg-white/12 hover:text-white'
                }`}
              >
                {placement.visible ? (
                  <Eye className="h-4 w-4" />
                ) : (
                  <EyeOff className="h-4 w-4" />
                )}
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        data-testid="hud-reset-all-btn"
        onClick={onResetProfile}
        className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-white/12 bg-white/[0.04] text-xs font-medium text-[#cfd5e0] transition-colors hover:bg-white/10 hover:text-white"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span>Сбросить всю раскладку</span>
      </button>
    </div>
  );
}
