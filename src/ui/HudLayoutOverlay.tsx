import { useState } from 'react';
import { Check, Grid3x3, Plus, RotateCcw, X } from 'lucide-react';
import {
  HUD_BLOCK_CATALOG,
  type HudBlockId,
  type HudLayoutProfile,
  type HudProfileKind,
} from '../core/ui/hudLayout';

interface HudLayoutOverlayProps {
  active: boolean;
  profileKind: HudProfileKind;
  profile: HudLayoutProfile;
  onToggleBlockVisible: (id: HudBlockId, visible: boolean) => void;
  onToggleSnapToGrid: () => void;
  onResetProfile: () => void;
  onDone: () => void;
}

export function HudLayoutOverlay({
  active,
  profileKind,
  profile,
  onToggleBlockVisible,
  onToggleSnapToGrid,
  onResetProfile,
  onDone,
}: HudLayoutOverlayProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  if (!active) return null;

  const hiddenCount = HUD_BLOCK_CATALOG.filter((b) => !profile.blocks[b.id].visible).length;

  return (
    <>
      {/* Subtle editing backdrop & optional alignment grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[38]"
        style={
          profile.snapToGrid
            ? {
                backgroundColor: 'rgba(10, 12, 16, 0.28)',
                backgroundImage:
                  'radial-gradient(rgba(224, 123, 57, 0.28) 1px, transparent 1px)',
                backgroundSize: '28px 28px',
              }
            : {
                backgroundColor: 'rgba(10, 12, 16, 0.22)',
              }
        }
      />

      {/* Centered floating edit control bar (stays clear of top and bottom HUD areas) */}
      <div
        data-testid="hud-edit-bar"
        role="region"
        aria-label="Редактирование расположения панелей"
        className="fixed left-1/2 top-[44%] z-[48] flex w-[min(372px,calc(100vw-20px))] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2"
      >
        <div className="flex w-full items-center justify-between gap-1.5 rounded-xl border border-[#e07b39]/50 bg-[#17191e]/98 px-2.5 py-2 shadow-2xl">
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="hud-edit-add-btn"
              onClick={() => setAddMenuOpen((v) => !v)}
              aria-expanded={addMenuOpen}
              className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                addMenuOpen
                  ? 'bg-white/16 text-white'
                  : 'bg-white/[0.06] text-[#e1e5ec] hover:bg-white/12'
              }`}
            >
              <Plus className="h-3.5 w-3.5 text-[#e07b39]" />
              <span>Блоки{hiddenCount > 0 ? ` (${hiddenCount})` : ''}</span>
            </button>

            <button
              type="button"
              data-testid="hud-edit-snap-btn"
              onClick={onToggleSnapToGrid}
              aria-pressed={profile.snapToGrid}
              title="Привязка к сетке экрана"
              aria-label="Привязка к сетке экрана"
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                profile.snapToGrid
                  ? 'bg-[#e07b39]/25 text-[#f5a96b] ring-1 ring-[#e07b39]/50'
                  : 'bg-white/[0.05] text-[#8d96a6] hover:bg-white/12 hover:text-white'
              }`}
            >
              <Grid3x3 className="h-4 w-4" />
            </button>

            <button
              type="button"
              data-testid="hud-edit-reset-btn"
              onClick={onResetProfile}
              title="Сбросить раскладку"
              aria-label="Сбросить раскладку"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.05] text-[#b7beca] transition-colors hover:bg-white/12 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            data-testid="hud-edit-done-btn"
            onClick={() => {
              setAddMenuOpen(false);
              onDone();
            }}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-[#e07b39] px-3.5 text-xs font-semibold text-[#121316] transition-colors hover:bg-[#eb8b4d] whitespace-nowrap"
          >
            <Check className="h-4 w-4" />
            <span>Готово</span>
          </button>
        </div>

        <p className="rounded-lg bg-[#141518]/85 px-2.5 py-1 text-center text-[11px] text-[#cfd5e0]">
          Перетаскивайте блоки · «×» убирает с экрана ({profileKind === 'mobile' ? 'мобильный вид' : 'широкий экран'})
        </p>

        {addMenuOpen && (
          <div
            data-testid="hud-edit-blocks-popover"
            className="panel-scroll max-h-[42vh] w-full overflow-y-auto rounded-xl border border-white/12 bg-[#17191e]/98 p-2 shadow-2xl"
          >
            <div className="mb-1.5 flex items-center justify-between px-1.5">
              <span className="text-[11px] font-semibold text-[#cfd5e0]">
                Элементы на экране
              </span>
              <button
                type="button"
                aria-label="Закрыть список блоков"
                onClick={() => setAddMenuOpen(false)}
                className="flex h-6 w-6 items-center justify-center rounded text-[#8d96a6] hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-1">
              {HUD_BLOCK_CATALOG.map((meta) => {
                const visible = profile.blocks[meta.id].visible;
                return (
                  <button
                    key={meta.id}
                    type="button"
                    disabled={!meta.removable}
                    onClick={() => onToggleBlockVisible(meta.id, !visible)}
                    aria-pressed={visible}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      !meta.removable
                        ? 'cursor-default bg-white/[0.02] text-[#8d96a6]'
                        : visible
                          ? 'bg-[#e07b39]/14 text-[#f5f6f8] hover:bg-[#e07b39]/22'
                          : 'bg-white/[0.04] text-[#9aa3b2] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">{meta.label}</span>
                    {!meta.removable ? (
                      <span className="text-[10px] text-[#7e8797]">всегда</span>
                    ) : visible ? (
                      <span className="text-[10.5px] font-semibold text-[#f5a96b]">Показан</span>
                    ) : (
                      <span className="text-[10.5px] font-medium text-[#8d96a6]">Добавить</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
