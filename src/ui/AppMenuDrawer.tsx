import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  Clock,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  FilePlus2,
  FileUp,
  FlipHorizontal2,
  FolderOpen,
  Grid3x3,
  HelpCircle,
  History,
  Info,
  LayoutGrid,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  SaveAll,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { APP_NAME, APP_VERSION, PROJECT_FILE_EXTENSION } from '../core/appMeta';
import type { UpdateCheckStatus } from '../core/io/updateChecker';
import type { RecentProjectEntry } from '../io/browserFiles';
import type { ExportFormat } from '../io/sceneExporter';
import { HudLayoutMenuView, type HudLayoutMenuViewProps } from './HudLayoutMenuView';
import { SettingsContent, type SettingsContentProps } from './SettingsPanel';

export type AppMenuView =
  | 'main'
  | 'settings'
  | 'hudLayout'
  | 'saveAs'
  | 'confirmNew'
  | 'export'
  | 'recents'
  | 'update'
  | 'info'
  | 'help';

export interface SceneInfoSummary {
  projectName: string;
  isDirty: boolean;
  lastSavedAt: string | null;
  objectCount: number;
  groupCount: number;
  vertexCount: number;
  edgeCount: number;
  faceCount: number;
  triangleCount: number;
  hiddenCount: number;
}

interface AppMenuDrawerProps {
  isOpen: boolean;
  initialView?: AppMenuView;
  projectName: string;
  isDirty: boolean;
  hasSelectedObject: boolean;
  selectedObjectName: string | null;
  sceneInfo: SceneInfoSummary;
  recentProjects: RecentProjectEntry[];
  hasAutosaveDraft: boolean;
  autosaveSavedAt: string | null;
  updateStatus: UpdateCheckStatus;
  settingsProps: SettingsContentProps;
  hudLayoutProps: HudLayoutMenuViewProps;
  onClose: () => void;
  onCreateNewConfirmed: () => void;
  onOpenProjectFile: () => void;
  onSaveProject: () => void;
  onSaveProjectAs: (name: string) => void;
  onOpenRecentProject: (entry: RecentProjectEntry) => void;
  onRestoreAutosave: () => void;
  onImportFile: () => void;
  onExportFormat: (format: ExportFormat | 'f3d') => void;
  hasClipboard: boolean;
  clipboardName: string | null;
  onCopySelected: () => void;
  onPasteClipboard: () => void;
  onDuplicateSelected: () => void;
  onOpenCopyDialog: (tab: 'copy' | 'mirror' | 'multiply') => void;
  onDeleteSelected: () => void;
  onFocusSelected: () => void;
  onShowAllObjects: () => void;
  onResetCamera: () => void;
  onCheckUpdate: () => void;
}

function MenuRow({
  icon,
  label,
  hint,
  onClick,
  disabled = false,
  danger = false,
  badge,
  testId,
  showChevron = false,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  badge?: string;
  testId?: string;
  showChevron?: boolean;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-[36px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] disabled:cursor-not-allowed disabled:opacity-40 ${
        danger
          ? 'text-[#f4908b] hover:bg-[#ef4444]/15'
          : 'text-[#e1e5ec] hover:bg-white/[0.08] active:bg-[#e07b39]/20'
      }`}
    >
      <span className={`shrink-0 ${danger ? 'text-[#f4908b]' : 'text-[#b7beca]'}`}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-tight">{label}</span>
        {hint && (
          <span className="block truncate text-[10.5px] leading-tight text-[#8d96a6]">
            {hint}
          </span>
        )}
      </span>
      {badge && (
        <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium text-[#c7cdd8]">
          {badge}
        </span>
      )}
      {showChevron && <ChevronRight className="h-4 w-4 shrink-0 text-[#7d8696]" />}
    </button>
  );
}

function SectionHeading({ children }: { children: string }) {
  return (
    <div className="mb-0.5 mt-2.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#7e8797] first:mt-0">
      {children}
    </div>
  );
}

function formatDateRu(iso: string | null): string {
  if (!iso) return 'не сохранялся';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const VIEW_TITLES: Record<AppMenuView, string> = {
  main: APP_NAME,
  settings: 'Настройки',
  hudLayout: 'Настройка интерфейса',
  saveAs: 'Сохранить как',
  confirmNew: 'Новый проект',
  export: 'Экспорт',
  recents: 'Недавние проекты',
  update: 'Проверка обновления',
  info: 'Информация о сцене',
  help: 'Справка по управлению',
};

export function AppMenuDrawer({
  isOpen,
  initialView = 'main',
  projectName,
  isDirty,
  hasSelectedObject,
  selectedObjectName,
  sceneInfo,
  recentProjects,
  hasAutosaveDraft,
  autosaveSavedAt,
  updateStatus,
  settingsProps,
  hudLayoutProps,
  onClose,
  onCreateNewConfirmed,
  onOpenProjectFile,
  onSaveProject,
  onSaveProjectAs,
  onOpenRecentProject,
  onRestoreAutosave,
  onImportFile,
  onExportFormat,
  hasClipboard,
  clipboardName,
  onCopySelected,
  onPasteClipboard,
  onDuplicateSelected,
  onOpenCopyDialog,
  onDeleteSelected,
  onFocusSelected,
  onShowAllObjects,
  onResetCamera,
  onCheckUpdate,
}: AppMenuDrawerProps) {
  const [view, setView] = useState<AppMenuView>(initialView);
  const [saveNameDraft, setSaveNameDraft] = useState(projectName);

  useEffect(() => {
    if (isOpen) {
      setView(initialView);
      setSaveNameDraft(projectName);
    }
  }, [isOpen, initialView, projectName]);

  if (!isOpen) return null;

  const handleCreateClick = () => {
    if (isDirty) {
      setView('confirmNew');
    } else {
      onCreateNewConfirmed();
      onClose();
    }
  };

  const handleSaveAsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = saveNameDraft.trim();
    if (!cleaned) return;
    onSaveProjectAs(cleaned);
    onClose();
  };

  const handleOpenUpdate = () => {
    setView('update');
    onCheckUpdate();
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Закрыть меню"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/50 backdrop-blur-[1px]"
      />

      {/* Drawer panel */}
      <nav
        aria-label="Главное меню приложения"
        data-testid="app-menu-drawer"
        className="relative z-10 flex h-full w-[min(320px,calc(100vw-40px))] flex-col border-r border-white/10 bg-[#17191e]/98 shadow-2xl"
      >
        {/* Header */}
        <div className="flex min-h-[3.5rem] shrink-0 items-center gap-2 border-b border-white/10 px-3 pt-[env(safe-area-inset-top)]">
          {view !== 'main' && (
            <button
              type="button"
              data-testid="menu-back-btn"
              onClick={() => setView('main')}
              aria-label="Назад в меню"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#c7cdd8] transition-colors hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="h-4.5 w-4.5" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-[#edf0f5]">
              {VIEW_TITLES[view]}
            </h2>
            {view === 'main' && (
              <p className="truncate text-[11px] text-[#8d96a6]">
                {projectName}
                {isDirty ? ' • изменено' : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            data-testid="menu-close-btn"
            onClick={onClose}
            aria-label="Закрыть меню"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#9aa3b2] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="panel-scroll flex-1 overflow-y-auto px-2.5 py-2.5">
          {view === 'main' && (
            <>
              {hasAutosaveDraft && (
                <button
                  type="button"
                  onClick={() => {
                    onRestoreAutosave();
                    onClose();
                  }}
                  className="mb-2 flex w-full items-center gap-2.5 rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/12 px-3 py-2 text-left text-xs text-[#e0f2fe] transition-colors hover:bg-[#38bdf8]/20"
                >
                  <History className="h-4 w-4 shrink-0 text-[#38bdf8]" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">Восстановить черновик</span>
                    <span className="block text-[11px] text-[#bae6fd]/80">
                      Автосохранение: {formatDateRu(autosaveSavedAt)}
                    </span>
                  </span>
                </button>
              )}

              <SectionHeading>Проект</SectionHeading>
              <MenuRow
                testId="menu-new-btn"
                icon={<FilePlus2 className="h-4 w-4" />}
                label="Создать"
                onClick={handleCreateClick}
              />
              <MenuRow
                testId="menu-open-btn"
                icon={<FolderOpen className="h-4 w-4" />}
                label="Открыть"
                badge={PROJECT_FILE_EXTENSION}
                onClick={() => {
                  onOpenProjectFile();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-save-btn"
                icon={<Save className="h-4 w-4" />}
                label="Сохранить"
                onClick={() => {
                  onSaveProject();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-save-as-btn"
                icon={<SaveAll className="h-4 w-4" />}
                label="Сохранить как…"
                showChevron
                onClick={() => {
                  setSaveNameDraft(projectName);
                  setView('saveAs');
                }}
              />
              <MenuRow
                testId="menu-recents-btn"
                icon={<Clock className="h-4 w-4" />}
                label="Недавние проекты"
                badge={recentProjects.length > 0 ? String(recentProjects.length) : undefined}
                showChevron
                onClick={() => setView('recents')}
              />

              <SectionHeading>Обмен файлами</SectionHeading>
              <MenuRow
                testId="menu-import-btn"
                icon={<FileUp className="h-4 w-4" />}
                label="Импорт"
                hint="OBJ, STL, .f3d"
                onClick={() => {
                  onImportFile();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-export-btn"
                icon={<FileDown className="h-4 w-4" />}
                label="Экспорт"
                hint="OBJ, STL, glTF 2.0"
                showChevron
                onClick={() => setView('export')}
              />

              <SectionHeading>Сцена и правка</SectionHeading>
              <MenuRow
                testId="menu-copy-btn"
                icon={<ClipboardCopy className="h-4 w-4" />}
                label="Копировать в буфер"
                hint={selectedObjectName ?? undefined}
                badge="Ctrl+C"
                disabled={!hasSelectedObject}
                onClick={() => {
                  onCopySelected();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-paste-btn"
                icon={<ClipboardPaste className="h-4 w-4" />}
                label="Вставить из буфера"
                hint={clipboardName ?? undefined}
                badge="Ctrl+V"
                disabled={!hasClipboard}
                onClick={() => {
                  onPasteClipboard();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-duplicate-btn"
                icon={<Copy className="h-4 w-4" />}
                label="Дублировать объект"
                hint={selectedObjectName ?? undefined}
                badge="Ctrl+D"
                disabled={!hasSelectedObject}
                onClick={() => {
                  onDuplicateSelected();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-mirror-btn"
                icon={<FlipHorizontal2 className="h-4 w-4" />}
                label="Зеркало…"
                hint="Отражение или зеркальная копия"
                badge="Ctrl+M"
                disabled={!hasSelectedObject}
                showChevron
                onClick={() => {
                  onOpenCopyDialog('mirror');
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-multiply-btn"
                icon={<Grid3x3 className="h-4 w-4" />}
                label="Тиражировать (массив)…"
                hint="Ряд, круг, спираль, матрица"
                badge="Ctrl+U"
                disabled={!hasSelectedObject}
                showChevron
                onClick={() => {
                  onOpenCopyDialog('multiply');
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-delete-btn"
                icon={<Trash2 className="h-4 w-4" />}
                label="Удалить выбранное"
                disabled={!hasSelectedObject}
                danger
                onClick={() => {
                  onDeleteSelected();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-focus-btn"
                icon={<Crosshair className="h-4 w-4" />}
                label="Фокус на объекте"
                disabled={!hasSelectedObject}
                onClick={() => {
                  onFocusSelected();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-show-all-btn"
                icon={<Eye className="h-4 w-4" />}
                label="Показать все объекты"
                badge={sceneInfo.hiddenCount > 0 ? String(sceneInfo.hiddenCount) : undefined}
                disabled={sceneInfo.hiddenCount === 0}
                onClick={() => {
                  onShowAllObjects();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-reset-camera-btn"
                icon={<RotateCcw className="h-4 w-4" />}
                label="Сбросить камеру"
                onClick={() => {
                  onResetCamera();
                  onClose();
                }}
              />
              <MenuRow
                testId="menu-info-btn"
                icon={<Info className="h-4 w-4" />}
                label="Информация о сцене"
                showChevron
                onClick={() => setView('info')}
              />

              <SectionHeading>Приложение</SectionHeading>
              <MenuRow
                testId="menu-hud-layout-btn"
                icon={<LayoutGrid className="h-4 w-4" />}
                label="Настройка интерфейса"
                hint="Положение, скрытие и отступы панелей"
                showChevron
                onClick={() => setView('hudLayout')}
              />
              <MenuRow
                testId="menu-settings-btn"
                icon={<SlidersHorizontal className="h-4 w-4" />}
                label="Настройки"
                showChevron
                onClick={() => setView('settings')}
              />
              <MenuRow
                testId="menu-update-btn"
                icon={<RefreshCw className="h-4 w-4" />}
                label="Проверить обновление"
                badge={`v${APP_VERSION}`}
                showChevron
                onClick={handleOpenUpdate}
              />
              <MenuRow
                testId="menu-help-btn"
                icon={<HelpCircle className="h-4 w-4" />}
                label="Справка по управлению"
                showChevron
                onClick={() => setView('help')}
              />
            </>
          )}

          {view === 'hudLayout' && (
            <HudLayoutMenuView
              {...hudLayoutProps}
              onStartEditMode={() => {
                hudLayoutProps.onStartEditMode();
                onClose();
              }}
            />
          )}

          {view === 'settings' && (
            <div className="px-1">
              <SettingsContent {...settingsProps} />
            </div>
          )}

          {view === 'saveAs' && (
            <form onSubmit={handleSaveAsSubmit} className="space-y-3 px-1 pt-1">
              <div>
                <label
                  htmlFor="save-as-name"
                  className="block text-xs font-medium text-[#cfd5e0]"
                >
                  Имя проекта
                </label>
                <input
                  id="save-as-name"
                  data-testid="save-as-input"
                  type="text"
                  autoFocus
                  value={saveNameDraft}
                  onChange={(e) => setSaveNameDraft(e.target.value)}
                  placeholder="Моя модель"
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/15 bg-[#0f1115] px-3 text-sm text-white placeholder-[#6f7889] focus:border-[#e07b39] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[#8d96a6]">
                  Будет сохранён файл с расширением <span className="font-mono-tabular text-[#cfd5e0]">{PROJECT_FILE_EXTENSION}</span> и добавлен в «Недавние».
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setView('main')}
                  className="h-10 flex-1 rounded-lg border border-white/10 bg-white/[0.04] text-xs font-medium text-[#c7cdd8] hover:bg-white/10"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  data-testid="save-as-confirm-btn"
                  disabled={!saveNameDraft.trim()}
                  className="h-10 flex-1 rounded-lg bg-[#e07b39] text-xs font-semibold text-[#121316] hover:bg-[#eb8b4d] disabled:opacity-45"
                >
                  Сохранить
                </button>
              </div>
            </form>
          )}

          {view === 'confirmNew' && (
            <div className="space-y-3 px-1 pt-1">
              <div className="flex items-start gap-2.5 rounded-lg border border-[#f59e0b]/35 bg-[#f59e0b]/10 p-3 text-xs text-[#fde68a]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#fbbf24]" />
                <div>
                  <p className="font-semibold">Есть несохранённые изменения</p>
                  <p className="mt-1 leading-snug text-[#fde68a]/85">
                    Создать чистую сцену? Текущие изменения в «{projectName}» будут потеряны, если не сохранить проект.
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSaveProject();
                    onCreateNewConfirmed();
                    onClose();
                  }}
                  className="h-10 w-full rounded-lg bg-[#e07b39] text-xs font-semibold text-[#121316] hover:bg-[#eb8b4d]"
                >
                  Сохранить и создать новый
                </button>
                <button
                  type="button"
                  data-testid="confirm-new-discard-btn"
                  onClick={() => {
                    onCreateNewConfirmed();
                    onClose();
                  }}
                  className="h-10 w-full rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/12 text-xs font-semibold text-[#fca5a5] hover:bg-[#ef4444]/20"
                >
                  Создать без сохранения
                </button>
                <button
                  type="button"
                  onClick={() => setView('main')}
                  className="h-10 w-full rounded-lg border border-white/10 bg-white/[0.04] text-xs font-medium text-[#c7cdd8] hover:bg-white/10"
                >
                  Отмена
                </button>
              </div>
            </div>
          )}

          {view === 'export' && (
            <div data-testid="menu-export-view" className="space-y-2 px-1">
              <p className="px-1 text-[11px] leading-snug text-[#8d96a6]">
                Экспортируются все видимые объекты сцены в мировых координатах.
              </p>
              <MenuRow
                testId="export-obj-btn"
                icon={<Download className="h-4.5 w-4.5" />}
                label="Wavefront OBJ (.obj)"
                hint="Универсальный формат полигонов"
                onClick={() => {
                  onExportFormat('obj');
                  onClose();
                }}
              />
              <MenuRow
                testId="export-stl-btn"
                icon={<Download className="h-4.5 w-4.5" />}
                label="Binary STL (.stl)"
                hint="Подходит для слайсеров и 3D-печати"
                onClick={() => {
                  onExportFormat('stl');
                  onClose();
                }}
              />
              <MenuRow
                testId="export-gltf-btn"
                icon={<Download className="h-4.5 w-4.5" />}
                label="glTF 2.0 (.gltf)"
                hint="С материалами и нормалями"
                onClick={() => {
                  onExportFormat('gltf');
                  onClose();
                }}
              />
              <MenuRow
                testId="export-f3d-btn"
                icon={<Save className="h-4.5 w-4.5" />}
                label={`Проект Форма3D (${PROJECT_FILE_EXTENSION})`}
                hint="Полная копия сцены и half-edge сетки"
                onClick={() => {
                  onExportFormat('f3d');
                  onClose();
                }}
              />
            </div>
          )}

          {view === 'recents' && (
            <div className="space-y-1.5 px-1">
              {recentProjects.length === 0 ? (
                <p className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-4 text-center text-xs text-[#8d96a6]">
                  Пока нет сохранённых проектов.
                </p>
              ) : (
                recentProjects.map((entry) => (
                  <MenuRow
                    key={entry.id}
                    icon={<Clock className="h-4 w-4" />}
                    label={entry.name}
                    hint={`${entry.objectCount} об. • ${formatDateRu(entry.savedAt)}`}
                    onClick={() => {
                      onOpenRecentProject(entry);
                      onClose();
                    }}
                  />
                ))
              )}
            </div>
          )}

          {view === 'update' && (
            <div data-testid="menu-update-view" className="space-y-3 px-1 pt-1">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#8d96a6]">Текущая версия</span>
                  <span className="font-mono-tabular font-semibold text-white">v{APP_VERSION}</span>
                </div>

                <div className="mt-3 flex items-start gap-2.5 text-xs">
                  {updateStatus.state === 'checking' && (
                    <>
                      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#e07b39]" />
                      <span className="text-[#cfd5e0]">Проверяем наличие обновлений…</span>
                    </>
                  )}
                  {updateStatus.state === 'up-to-date' && (
                    <>
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4ade80]" />
                      <span className="text-[#d1fae5]">
                        Установлена актуальная версия (v{updateStatus.latestVersion}).
                      </span>
                    </>
                  )}
                  {updateStatus.state === 'available' && (
                    <>
                      <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#38bdf8]" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <p className="font-semibold text-[#e0f2fe]">
                          Доступна новая версия v{updateStatus.latestVersion}
                        </p>
                        {updateStatus.notes && (
                          <p className="text-[11px] leading-snug text-[#bae6fd]/85">
                            {updateStatus.notes}
                          </p>
                        )}
                        {updateStatus.url && (
                          <a
                            href={updateStatus.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#38bdf8] px-3 text-xs font-semibold text-[#0b1220] hover:bg-[#7dd3fc]"
                          >
                            <span>Скачать обновление</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </>
                  )}
                  {(updateStatus.state === 'unconfigured' || updateStatus.state === 'error') && (
                    <>
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#f5a96b]" />
                      <span className="leading-snug text-[#cfd5e0]">{updateStatus.message}</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onCheckUpdate}
                disabled={updateStatus.state === 'checking'}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] text-xs font-medium text-[#e1e5ec] hover:bg-white/10 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Проверить снова</span>
              </button>

              <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3 text-[11px] text-[#8d96a6]">
                <p className="font-semibold text-[#cfd5e0]">Подключенный репозиторий</p>
                <a
                  href="https://github.com/ShenFRusH/3D-modeling-"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1.5 font-medium text-[#38bdf8] hover:underline"
                >
                  <span>ShenFRusH/3D-modeling-</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}

          {view === 'info' && (
            <div data-testid="menu-info-view" className="space-y-2 px-1 pt-1 text-xs">
              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                {[
                  ['Проект', sceneInfo.projectName],
                  ['Статус', sceneInfo.isDirty ? 'Есть изменения' : 'Сохранён'],
                  ['Сохранение', formatDateRu(sceneInfo.lastSavedAt)],
                  ['Объектов', String(sceneInfo.objectCount)],
                  ['Групп', String(sceneInfo.groupCount)],
                  ['Вершин', sceneInfo.vertexCount.toLocaleString('ru-RU')],
                  ['Рёбер', sceneInfo.edgeCount.toLocaleString('ru-RU')],
                  ['Граней', sceneInfo.faceCount.toLocaleString('ru-RU')],
                  ['Треугольников', sceneInfo.triangleCount.toLocaleString('ru-RU')],
                  ['Скрыто', String(sceneInfo.hiddenCount)],
                  ['Версия приложения', `v${APP_VERSION}`],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-2">
                    <span className="text-[#8d96a6]">{label}</span>
                    <span className="truncate font-mono-tabular font-medium text-[#edf0f5]">
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {view === 'help' && (
            <div data-testid="menu-help-view" className="space-y-2 px-1 pt-1 text-xs text-[#cfd5e0]">
              {[
                ['1 палец в 3D', 'Вращение камеры вокруг сцены'],
                ['1 палец в орто-видах', 'Перемещение камеры (кроме «3D · Орто»)'],
                ['2 пальца (щипок / сдвиг)', 'Масштаб и перемещение камеры'],
                ['Свайп 2 пальцами влево/вправо', 'Смена вида в «Сверху», «Спереди», «Справа»'],
                ['Удержание кнопки сетки', 'Настройка шага сетки пола'],
                ['Кнопка «+» слева', 'Добавление примитивов в сцену'],
                ['Ctrl+C / Ctrl+V / Ctrl+D', 'Копировать, вставить и дублировать объект'],
                ['Ctrl+M / Ctrl+U', 'Зеркальное отражение и тиражирование (как в Archicad)'],
                ['Ctrl+Z / Ctrl+Shift+Z', 'Отмена и повтор последнего действия'],
              ].map(([title, desc]) => (
                <div
                  key={title}
                  className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2"
                >
                  <p className="font-semibold text-[#edf0f5]">{title}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[#949dad]">{desc}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-white/10 px-4 py-2.5 text-[11px] text-[#7e8797]">
          {APP_NAME} · v{APP_VERSION}
        </div>
      </nav>
    </div>
  );
}
