import { useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import type { EntityId } from '../core/id';
import type { SceneObjectSummary } from '../core/scene/sceneGraph';

interface CreateGroupDialogProps {
  objects: SceneObjectSummary[];
  defaultName: string;
  initialSelectedIds: EntityId[];
  onCancel: () => void;
  onConfirm: (groupName: string, memberIds: EntityId[]) => void;
}

export function CreateGroupDialog({
  objects,
  defaultName,
  initialSelectedIds,
  onCancel,
  onConfirm,
}: CreateGroupDialogProps) {
  const [groupName, setGroupName] = useState(defaultName);
  const [selectedIds, setSelectedIds] = useState<Set<EntityId>>(
    () => new Set(initialSelectedIds),
  );

  const toggleMember = (id: EntityId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(objects.map((o) => o.id)));
  };

  const clearAll = () => {
    setSelectedIds(new Set());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0) return;
    onConfirm(groupName.trim() || defaultName, Array.from(selectedIds));
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Создание группы объектов"
        data-testid="create-group-dialog"
        className="flex max-h-[86vh] w-full max-w-[380px] flex-col rounded-2xl border border-white/12 bg-[#1b1d22] p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <FolderPlus className="h-4 w-4 text-[#e07b39]" />
            <h2 className="text-base font-semibold text-[#edf0f5]">Новая группа</h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Закрыть окно группы"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-[#c3cad6]">Название группы</span>
            <input
              type="text"
              data-testid="create-group-name"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="h-10 w-full rounded-lg border border-white/12 bg-[#121418] px-3 text-sm text-white outline-none focus:border-[#e07b39]"
            />
          </label>

          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#c3cad6]">
              Объекты в группе ({selectedIds.size})
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={selectAll}
                className="text-[#f0a56f] hover:underline"
              >
                Выбрать все
              </button>
              <button
                type="button"
                onClick={clearAll}
                className="text-[#9aa3b2] hover:underline"
              >
                Снять
              </button>
            </div>
          </div>

          <div className="panel-scroll min-h-[140px] flex-1 overflow-y-auto rounded-xl border border-white/10 bg-[#14161a] p-1.5">
            {objects.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-[#7f8899]">
                В сцене пока нет объектов для объединения
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {objects.map((obj) => {
                  const checked = selectedIds.has(obj.id);
                  return (
                    <li key={obj.id}>
                      <label
                        data-testid={`group-member-${obj.id}`}
                        className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition-colors ${
                          checked
                            ? 'bg-[#e07b39]/16 text-white'
                            : 'bg-white/[0.02] text-[#c7cdd8] hover:bg-white/[0.06]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMember(obj.id)}
                          className="h-4 w-4 shrink-0 accent-[#e07b39]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">
                            {obj.name}
                          </span>
                          <span className="font-mono-tabular block truncate text-[11px] text-[#8d96a6]">
                            {obj.isGroup
                              ? `Группа · ${obj.childCount} эл.`
                              : `${obj.dimensions.width.toFixed(2)}×${obj.dimensions.height.toFixed(2)}×${obj.dimensions.depth.toFixed(2)}`}
                            {obj.parentName ? ` · в «${obj.parentName}»` : ''}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="h-10 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-xs font-semibold text-[#c7cdd8] transition-colors hover:bg-white/10"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={selectedIds.size === 0}
              data-testid="confirm-create-group"
              className="h-10 rounded-xl bg-[#e07b39] px-5 text-xs font-semibold text-[#121316] transition-colors hover:bg-[#ea8a4b] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Создать группу
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
