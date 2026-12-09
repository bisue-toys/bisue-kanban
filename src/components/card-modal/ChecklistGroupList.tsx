import { useState } from 'react';
import {
  CheckSquare,
  Pencil,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { ChecklistGroup } from '../../domain/types';
import { focusFallbackAfterRemoval } from '../../infrastructure/focusUtils';
import { useKanban } from '../../state/useKanban';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { InlineTextInput } from '../ui/InlineTextInput';

export interface ChecklistGroupListProps {
  readonly cardId: string;
  readonly groups: readonly ChecklistGroup[];
}

export function ChecklistGroupList({
  cardId,
  groups,
}: ChecklistGroupListProps) {
  const { dispatch } = useKanban();

  const [isAddingGroup, setIsAddingGroup] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [addingItemGroupId, setAddingItemGroupId] = useState<string | null>(
    null,
  );
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<ChecklistGroup | null>(
    null,
  );

  return (
    <>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-600">
            체크리스트 그룹
          </span>
          <button
            type="button"
            data-checklist-add-group="true"
            onClick={() => setIsAddingGroup(true)}
            className="inline-flex min-h-6 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.25 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
          >
            <Plus className="h-3 w-3" />
            <span>그룹 추가</span>
          </button>
        </div>

        {isAddingGroup ? (
          <div className="kb-surface-enter rounded-xl border border-indigo-200 bg-white p-2.5 shadow-2xs">
            <InlineTextInput
              placeholder="새 체크리스트 그룹명 (예: 스펙 확인 필요)..."
              onSave={(title) => {
                dispatch({
                  type: 'ADD_CHECKLIST_GROUP',
                  cardId,
                  title,
                });
                setIsAddingGroup(false);
              }}
              onCancel={() => setIsAddingGroup(false)}
            />
          </div>
        ) : null}

        {groups.length === 0 && !isAddingGroup ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 px-3 py-5 text-center text-xs text-slate-500">
            체크리스트 그룹을 추가해 세부 작업을 단계별로 관리해 보세요.
          </div>
        ) : null}

        {groups.map((group) => {
          const total = group.items.length;
          const completed = group.items.filter((i) => i.completed).length;
          const percent =
            total > 0 ? Math.round((completed / total) * 100) : 0;
          const isAllDone = total > 0 && completed === total;

          return (
            <div
              key={group.id}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-3 shadow-2xs"
            >
              {/* Group Header */}
              <div className="mb-1.5 flex items-center justify-between gap-2">
                {editingGroupId === group.id ? (
                  <InlineTextInput
                    initialValue={group.title}
                    restoreInitialWhenEmpty
                    onSave={(title) => {
                      dispatch({
                        type: 'RENAME_CHECKLIST_GROUP',
                        cardId,
                        groupId: group.id,
                        title,
                      });
                      setEditingGroupId(null);
                    }}
                    onCancel={() => setEditingGroupId(null)}
                  />
                ) : (
                  <>
                    <div className="flex min-w-0 items-center gap-2">
                      <h3
                        onDoubleClick={() => setEditingGroupId(group.id)}
                        className="truncate text-[13px] font-bold text-slate-900"
                      >
                        {group.title}
                      </h3>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          isAllDone
                            ? 'bg-green-100 text-green-700'
                            : 'bg-indigo-50 text-indigo-700'
                        }`}
                      >
                        {completed} / {total} ({percent}%)
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1 text-slate-500">
                      <button
                        type="button"
                        onClick={() => setEditingGroupId(group.id)}
                        title="그룹명 수정"
                        aria-label={`${group.title} 그룹명 수정`}
                        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (group.items.length > 0) {
                            setDeletingGroup(group);
                          } else {
                            dispatch({
                              type: 'DELETE_CHECKLIST_GROUP',
                              cardId,
                              groupId: group.id,
                            });
                            focusFallbackAfterRemoval([
                              '[data-checklist-add-group="true"]',
                            ]);
                          }
                        }}
                        title="그룹 삭제"
                        aria-label={`${group.title} 그룹 삭제`}
                        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Progress Bar */}
              <div
                role="progressbar"
                aria-label={`${group.title} 달성률`}
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mb-2 h-1.5 overflow-hidden rounded-full bg-slate-100"
              >
                <div
                  style={{ width: `${percent}%` }}
                  className={`h-full transition-all duration-300 ease-out ${
                    isAllDone ? 'bg-green-600' : 'bg-indigo-600'
                  }`}
                />
              </div>

              {/* Group Items */}
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const itemKey = `${group.id}:${item.id}`;
                  const isEditingItem = editingItemKey === itemKey;

                  if (isEditingItem) {
                    return (
                      <div key={item.id} className="py-0.5">
                        <InlineTextInput
                          initialValue={item.text}
                          restoreInitialWhenEmpty
                          onSave={(text) => {
                            dispatch({
                              type: 'UPDATE_CHECKLIST_ITEM',
                              cardId,
                              groupId: group.id,
                              itemId: item.id,
                              patch: { text },
                            });
                            setEditingItemKey(null);
                          }}
                          onCancel={() => setEditingItemKey(null)}
                        />
                      </div>
                    );
                  }

                  return (
                    <div
                      key={item.id}
                      className="group/item flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-slate-50"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <button
                          type="button"
                          aria-pressed={item.completed}
                          onClick={() =>
                            dispatch({
                              type: 'UPDATE_CHECKLIST_ITEM',
                              cardId,
                              groupId: group.id,
                              itemId: item.id,
                              patch: { completed: !item.completed },
                            })
                          }
                          aria-label={`${item.text} 완료 체크 토글`}
                          className="inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-slate-500 hover:text-indigo-600"
                        >
                          {item.completed ? (
                            <CheckSquare
                              className="kb-check-pop h-3.75 w-3.75 text-indigo-600"
                              aria-hidden="true"
                            />
                          ) : (
                            <Square
                              className="h-3.75 w-3.75 transition-transform hover:scale-105"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                        <span
                          onDoubleClick={() => setEditingItemKey(itemKey)}
                          className={`min-w-0 flex-1 text-xs leading-snug transition-colors duration-150 ${
                            item.completed
                              ? 'text-slate-500 line-through'
                              : 'font-medium text-slate-800'
                          }`}
                        >
                          {item.text}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1 text-slate-500 opacity-85 transition-opacity group-hover/item:opacity-100">
                        <button
                          type="button"
                          onClick={() => setEditingItemKey(itemKey)}
                          title="항목 수정"
                          aria-label={`${item.text} 항목 수정`}
                          className="inline-flex min-h-6 min-w-6 items-center justify-center rounded hover:bg-slate-200/70 hover:text-slate-700"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            dispatch({
                              type: 'DELETE_CHECKLIST_ITEM',
                              cardId,
                              groupId: group.id,
                              itemId: item.id,
                            });
                            focusFallbackAfterRemoval([
                              `[data-checklist-add-item="${group.id}"]`,
                              '[data-checklist-add-group="true"]',
                            ]);
                          }}
                          title="항목 삭제"
                          aria-label={`${item.text} 항목 삭제`}
                          className="inline-flex min-h-6 min-w-6 items-center justify-center rounded hover:bg-red-50 hover:text-red-600"
                        >
                          <X className="h-3.25 w-3.25" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Add Item Inline */}
              {addingItemGroupId === group.id ? (
                <div className="mt-1.5">
                  <InlineTextInput
                    placeholder="새 체크리스트 항목 입력..."
                    onSave={(text) => {
                      dispatch({
                        type: 'ADD_CHECKLIST_ITEM',
                        cardId,
                        groupId: group.id,
                        text,
                      });
                      setAddingItemGroupId(null);
                    }}
                    onCancel={() => setAddingItemGroupId(null)}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  data-checklist-add-item={group.id}
                  onClick={() => setAddingItemGroupId(group.id)}
                  className="mt-1.5 inline-flex min-h-6 items-center gap-1 self-start text-[11.5px] font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  <Plus className="h-3 w-3" />
                  <span>항목 추가</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={deletingGroup !== null}
        title="체크리스트 그룹 삭제"
        description={
          deletingGroup
            ? `"${deletingGroup.title}" 체크리스트 그룹과 그룹 내 항목 ${deletingGroup.items.length}개를 모두 삭제하시겠습니까?`
            : ''
        }
        confirmLabel="그룹 삭제"
        onCancel={() => setDeletingGroup(null)}
        onConfirm={() => {
          if (deletingGroup) {
            dispatch({
              type: 'DELETE_CHECKLIST_GROUP',
              cardId,
              groupId: deletingGroup.id,
            });
          }
          setDeletingGroup(null);
          focusFallbackAfterRemoval(['[data-checklist-add-group="true"]']);
        }}
      />
    </>
  );
}
