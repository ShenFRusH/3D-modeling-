import type { RenderStats } from '../render/viewportRenderer';

interface DebugOverlayProps {
  stats: RenderStats;
}

export function DebugOverlay({ stats }: DebugOverlayProps) {
  return (
    <div
      data-testid="debug-overlay"
      aria-label="Отладочная статистика рендера"
      className="pointer-events-none fixed top-[116px] left-2.5 z-20 rounded-xl border border-white/10 bg-[#17191d]/95 px-3.5 py-2.5 shadow-lg md:top-auto md:bottom-4 md:left-4"
    >
      <div className="font-mono-tabular grid grid-cols-2 gap-x-5 gap-y-1 text-xs">
        <span className="text-[#8e97a8]">FPS</span>
        <span className="text-right font-medium text-[#f0a56f]">{stats.fps}</span>

        <span className="text-[#8e97a8]">Кадр</span>
        <span className="text-right text-[#e4e7ed]">{stats.frameTimeMs.toFixed(1)} мс</span>

        <span className="text-[#8e97a8]">Треугольники</span>
        <span className="text-right text-[#e4e7ed]">
          {stats.totalTriangles.toLocaleString('ru-RU')}
        </span>

        <span className="text-[#8e97a8]">Грани</span>
        <span className="text-right text-[#e4e7ed]">
          {stats.totalFaces.toLocaleString('ru-RU')}
        </span>

        <span className="text-[#8e97a8]">Вершины</span>
        <span className="text-right text-[#e4e7ed]">
          {stats.totalVertices.toLocaleString('ru-RU')}
        </span>

        <span className="text-[#8e97a8]">Draw calls</span>
        <span className="text-right text-[#e4e7ed]">{stats.drawCalls}</span>

        <span className="text-[#8e97a8]">Отсечено</span>
        <span className="text-right text-[#e4e7ed]">{stats.culledObjects}</span>

        <span className="text-[#8e97a8]">Движок</span>
        <span className="text-right text-[#c5ccd8]">
          {stats.isSoftwareGl ? 'WebGL 2.0 (SW)' : 'WebGL 2.0'}
        </span>
      </div>
    </div>
  );
}
