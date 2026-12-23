import {
  Box,
  Circle,
  Cylinder,
  Plus,
  Square,
  Torus,
  X,
} from 'lucide-react';
import { PRIMITIVE_CATALOG, type PrimitiveType } from '../core/mesh/primitives';

interface PrimitivesPanelProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  onAddPrimitive: (type: PrimitiveType) => void;
}

function PrimitiveIcon({ type }: { type: PrimitiveType }) {
  switch (type) {
    case 'cube':
      return <Box className="h-5 w-5 shrink-0" />;
    case 'sphere':
      return <Circle className="h-5 w-5 shrink-0" />;
    case 'cylinder':
      return <Cylinder className="h-5 w-5 shrink-0" />;
    case 'plane':
      return <Square className="h-5 w-5 shrink-0" />;
    case 'torus':
      return <Torus className="h-5 w-5 shrink-0" />;
  }
}

export function PrimitivesPanel({
  isOpen,
  onToggleOpen,
  onAddPrimitive,
}: PrimitivesPanelProps) {
  return (
    <aside
      aria-label="Добавить объект"
      className={`fixed left-2.5 top-[76px] z-20 flex max-h-[calc(100vh-190px)] flex-col rounded-xl border border-white/10 bg-[#1b1d22]/95 shadow-lg sm:left-4 sm:top-[84px] md:max-h-[calc(100vh-150px)] ${
        isOpen ? 'w-[208px] sm:w-[224px]' : 'w-auto'
      }`}
    >
      {!isOpen ? (
        <button
          type="button"
          data-testid="add-object-btn"
          onClick={onToggleOpen}
          aria-expanded={false}
          aria-label="Добавить объект"
          title="Добавить объект"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#e07b39] transition-colors hover:bg-white/8 hover:text-[#f5a96b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-11 sm:w-11"
        >
          <Plus className="h-5 w-5 stroke-[2.25]" />
        </button>
      ) : (
        <>
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/8 pl-3.5 pr-1.5 sm:h-12">
            <span className="flex items-center gap-2 text-sm font-semibold text-[#e8eaee]">
              <Plus className="h-4 w-4 text-[#e07b39]" />
              <span>Добавить</span>
            </span>
            <button
              type="button"
              data-testid="add-object-btn"
              onClick={onToggleOpen}
              aria-expanded={true}
              aria-label="Закрыть меню добавления"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa3b2] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            data-testid="add-object-menu"
            className="panel-scroll overflow-y-auto p-2"
          >
            <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[#8d96a6]">
              Примитивы
            </div>
            <div className="flex flex-col gap-1">
              {PRIMITIVE_CATALOG.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => onAddPrimitive(item.type)}
                  className="flex h-10 w-full items-center gap-3 rounded-lg bg-white/[0.04] px-3 text-left text-sm font-medium text-[#e1e5ec] transition-colors hover:bg-white/10 active:bg-[#e07b39]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-11"
                >
                  <span className="text-[#c5ccd8]">
                    <PrimitiveIcon type={item.type} />
                  </span>
                  <span className="whitespace-nowrap">{item.labelRu}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
