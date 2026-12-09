import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import {
  ArrowLeft,
  Check,
  PanelLeftOpen,
  Pencil,
  Plus,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react';
import { sortByOrder } from '../../domain/orderRules';
import {
  getRelativeLuminance,
  hasDuplicateTagNameInOverlappingScope,
  normalizeHexColor,
  PRESET_TAG_COLORS,
} from '../../domain/tagRules';
import type { Tag, TagScope } from '../../domain/types';
import { focusFallbackAfterRemoval } from '../../infrastructure/focusUtils';
import { useKanban } from '../../state/useKanban';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { TagBadge } from '../ui/TagBadge';

const PRESET_COLOR_LABELS: Readonly<Record<string, string>> = {
  '#2563EB': '파란색 (#2563EB)',
  '#EF4444': '빨간색 (#EF4444)',
  '#16A34A': '초록색 (#16A34A)',
  '#EA580C': '주황색 (#EA580C)',
  '#7C3AED': '보라색 (#7C3AED)',
  '#0D9488': '청록색 (#0D9488)',
  '#CA8A04': '노란색 (#CA8A04)',
  '#475569': '슬레이트 회색 (#475569)',
};

function describePresetHexColor(hex: string): string {
  return PRESET_COLOR_LABELS[hex.toUpperCase()] ?? hex;
}

type CreationScopeMode = 'global' | 'workspace' | 'board';

interface EditingTagDraft {
  readonly tagId: string;
  readonly name: string;
  readonly color: string;
  readonly error: string | null;
}

export function TagManagementView() {
  const {
    data,
    activeBoard,
    sidebarCollapsed,
    dispatch,
    returnToBoardView,
    toggleSidebarCollapsed,
  } = useKanban();

  const orderedWorkspaces = useMemo(
    () => sortByOrder(data.workspaces),
    [data.workspaces],
  );
  const orderedBoards = useMemo(() => sortByOrder(data.boards), [data.boards]);

  const initialWsId =
    activeBoard?.workspaceId ?? orderedWorkspaces[0]?.id ?? '';
  const initialBoardId =
    activeBoard?.id ??
    orderedBoards.find((b) => b.workspaceId === initialWsId)?.id ??
    orderedBoards[0]?.id ??
    '';

  const [scopeMode, setScopeMode] = useState<CreationScopeMode>(
    activeBoard ? 'workspace' : 'global',
  );
  const [selectedWsId, setSelectedWsId] = useState<string>(initialWsId);
  const [selectedBoardId, setSelectedBoardId] =
    useState<string>(initialBoardId);
  const [inspectWsId, setInspectWsId] = useState<string>(initialWsId);
  const [inspectBoardId, setInspectBoardId] =
    useState<string>(initialBoardId);

  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<string>(
    PRESET_TAG_COLORS[0] ?? '#2563EB',
  );
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingDraft, setEditingDraft] = useState<EditingTagDraft | null>(
    null,
  );
  const [deletingTag, setDeletingTag] = useState<Tag | null>(null);

  const lastSyncedActiveBoardIdRef = useRef<string | undefined>(activeBoard?.id);

  useEffect(() => {
    if (activeBoard && activeBoard.id !== lastSyncedActiveBoardIdRef.current) {
      lastSyncedActiveBoardIdRef.current = activeBoard.id;
      setSelectedWsId(activeBoard.workspaceId);
      setSelectedBoardId(activeBoard.id);
      setInspectWsId(activeBoard.workspaceId);
      setInspectBoardId(activeBoard.id);
    } else if (!activeBoard) {
      lastSyncedActiveBoardIdRef.current = undefined;
    }
  }, [activeBoard]);

  const resolvedCreateWsId = orderedWorkspaces.some(
    (ws) => ws.id === selectedWsId,
  )
    ? selectedWsId
    : orderedWorkspaces[0]?.id ?? '';

  const resolvedCreateBoard =
    orderedBoards.find(
      (b) => b.id === selectedBoardId && b.workspaceId === resolvedCreateWsId,
    ) ??
    orderedBoards.find((b) => b.workspaceId === resolvedCreateWsId) ??
    orderedBoards[0] ??
    null;

  const resolvedInspectWsId = orderedWorkspaces.some(
    (ws) => ws.id === inspectWsId,
  )
    ? inspectWsId
    : orderedWorkspaces[0]?.id ?? '';

  const resolvedInspectBoard =
    orderedBoards.find(
      (b) => b.id === inspectBoardId && b.workspaceId === resolvedInspectWsId,
    ) ??
    orderedBoards.find((b) => b.workspaceId === resolvedInspectWsId) ??
    null;

  const resolveCreationScope = (): TagScope | null => {
    if (scopeMode === 'global') {
      return { type: 'global' };
    }
    if (scopeMode === 'workspace') {
      if (!resolvedCreateWsId) return null;
      return { type: 'workspace', workspaceId: resolvedCreateWsId };
    }
    if (!resolvedCreateBoard) return null;
    return {
      type: 'board',
      workspaceId: resolvedCreateBoard.workspaceId,
      boardId: resolvedCreateBoard.id,
    };
  };

  const handleScopeSelectChange = (encodedValue: string) => {
    setCreateError(null);
    if (encodedValue === 'global') {
      setScopeMode('global');
      return;
    }
    if (encodedValue.startsWith('ws:')) {
      const wsId = encodedValue.slice(3);
      setScopeMode('workspace');
      setSelectedWsId(wsId);
      setInspectWsId(wsId);
      const firstBoardInWs = orderedBoards.find((b) => b.workspaceId === wsId);
      if (firstBoardInWs) {
        setSelectedBoardId(firstBoardInWs.id);
        setInspectBoardId(firstBoardInWs.id);
      }
      return;
    }
    if (encodedValue.startsWith('bd:')) {
      const bdId = encodedValue.slice(3);
      const targetBoard = orderedBoards.find((b) => b.id === bdId);
      if (targetBoard) {
        setScopeMode('board');
        setSelectedBoardId(targetBoard.id);
        setSelectedWsId(targetBoard.workspaceId);
        setInspectBoardId(targetBoard.id);
        setInspectWsId(targetBoard.workspaceId);
      }
    }
  };

  const currentScopeEncoded = useMemo(() => {
    if (scopeMode === 'global') return 'global';
    if (scopeMode === 'workspace' && resolvedCreateWsId) {
      return `ws:${resolvedCreateWsId}`;
    }
    if (scopeMode === 'board' && resolvedCreateBoard) {
      return `bd:${resolvedCreateBoard.id}`;
    }
    return 'global';
  }, [scopeMode, resolvedCreateWsId, resolvedCreateBoard]);

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    setCreateError(null);

    const trimmedName = newTagName.trim();
    if (!trimmedName) {
      setCreateError('태그 이름을 입력해 주세요.');
      return;
    }

    const validColor = normalizeHexColor(newTagColor);
    if (!validColor) {
      setCreateError('올바른 #HEX 색상 코드(예: #2563EB)를 입력해 주세요.');
      return;
    }

    const targetScope = resolveCreationScope();
    if (!targetScope) {
      setCreateError('선택한 범위에 해당하는 워크스페이스 또는 보드가 없습니다.');
      return;
    }

    if (
      hasDuplicateTagNameInOverlappingScope(data.tags, trimmedName, targetScope)
    ) {
      setCreateError(
        `"${trimmedName}" 태그는 유효 범위가 겹치는 경로에 이미 존재합니다.`,
      );
      return;
    }

    dispatch({
      type: 'ADD_TAG',
      name: trimmedName,
      color: validColor,
      scope: targetScope,
    });
    if (targetScope.type === 'workspace') {
      setInspectWsId(targetScope.workspaceId);
    } else if (targetScope.type === 'board') {
      setInspectWsId(targetScope.workspaceId);
      setInspectBoardId(targetScope.boardId);
    }
    setNewTagName('');
  };

  const handleSaveEdit = (tag: Tag) => {
    if (!editingDraft || editingDraft.tagId !== tag.id) return;

    const trimmed = editingDraft.name.trim();
    if (!trimmed) {
      setEditingDraft({ ...editingDraft, error: '태그 이름을 입력해 주세요.' });
      return;
    }

    const validColor = normalizeHexColor(editingDraft.color);
    if (!validColor) {
      setEditingDraft({
        ...editingDraft,
        error: '올바른 #HEX 색상 코드를 입력해 주세요.',
      });
      return;
    }

    if (
      hasDuplicateTagNameInOverlappingScope(
        data.tags,
        trimmed,
        tag.scope,
        tag.id,
      )
    ) {
      setEditingDraft({
        ...editingDraft,
        error: '겹치는 범위에 동일한 이름의 태그가 이미 존재합니다.',
      });
      return;
    }

    dispatch({
      type: 'UPDATE_TAG',
      tagId: tag.id,
      name: trimmed,
      color: validColor,
    });
    setEditingDraft(null);
    focusFallbackAfterRemoval([
      `[data-tag-edit-btn="${tag.id}"]`,
      '#new-tag-name',
    ]);
  };

  const globalTags = useMemo(
    () => data.tags.filter((t) => t.scope.type === 'global'),
    [data.tags],
  );

  const workspaceTags = useMemo(
    () =>
      data.tags.filter(
        (t) =>
          t.scope.type === 'workspace' &&
          t.scope.workspaceId === resolvedInspectWsId,
      ),
    [data.tags, resolvedInspectWsId],
  );

  const boardTags = useMemo(
    () =>
      resolvedInspectBoard
        ? data.tags.filter(
            (t) =>
              t.scope.type === 'board' &&
              t.scope.boardId === resolvedInspectBoard.id,
          )
        : [],
    [data.tags, resolvedInspectBoard],
  );

  const deletingTagUsageCount = useMemo(() => {
    if (!deletingTag) return 0;
    return data.cards.filter((c) => c.tagIds.includes(deletingTag.id)).length;
  }, [data.cards, deletingTag]);

  const renderTagRow = (tag: Tag) => {
    const isEditing = editingDraft?.tagId === tag.id;

    if (isEditing && editingDraft) {
      return (
        <div
          key={tag.id}
          className="flex flex-col gap-2.5 rounded-lg border border-indigo-300 bg-indigo-50/40 p-2.5"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              autoFocus
              aria-label="태그 이름 수정"
              value={editingDraft.name}
              onChange={(e) =>
                setEditingDraft({
                  ...editingDraft,
                  name: e.target.value,
                  error: null,
                })
              }
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveEdit(tag);
                } else if (e.key === 'Escape') {
                  setEditingDraft(null);
                  focusFallbackAfterRemoval([
                    `[data-tag-edit-btn="${tag.id}"]`,
                    '#new-tag-name',
                  ]);
                }
              }}
              className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <div className="inline-flex min-h-6 items-center gap-1.25 rounded-md border border-slate-200 bg-white px-2 py-0.75">
              <input
                type="color"
                aria-label="태그 색상 선택기"
                value={normalizeHexColor(editingDraft.color) ?? '#2563EB'}
                onChange={(e) =>
                  setEditingDraft({
                    ...editingDraft,
                    color: e.target.value.toUpperCase(),
                    error: null,
                  })
                }
                className="h-5 w-6 shrink-0 cursor-pointer border-0 bg-transparent p-0"
              />
              <input
                type="text"
                aria-label="태그 색상 HEX 코드"
                value={editingDraft.color}
                maxLength={7}
                placeholder="#2563EB"
                onChange={(e) =>
                  setEditingDraft({
                    ...editingDraft,
                    color: e.target.value.toUpperCase(),
                    error: null,
                  })
                }
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveEdit(tag);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingDraft(null);
                    focusFallbackAfterRemoval([
                      `[data-tag-edit-btn="${tag.id}"]`,
                      '#new-tag-name',
                    ]);
                  }
                }}
                className="w-16 bg-transparent font-mono text-[11px] font-semibold text-slate-700 uppercase focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {PRESET_TAG_COLORS.map((hex) => {
                const isSelected = normalizeHexColor(editingDraft.color) === hex;
                const checkColor =
                  getRelativeLuminance(hex) > 0.35 ? '#0F172A' : '#FFFFFF';
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() =>
                      setEditingDraft({
                        ...editingDraft,
                        color: hex,
                        error: null,
                      })
                    }
                    style={{
                      backgroundColor: hex,
                      color: checkColor,
                    }}
                    aria-label={`색상 ${describePresetHexColor(hex)}`}
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full ${
                      isSelected ? 'ring-2 ring-indigo-600 ring-offset-1' : ''
                    }`}
                  >
                    {isSelected ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditingDraft(null);
                  focusFallbackAfterRemoval([
                    `[data-tag-edit-btn="${tag.id}"]`,
                    '#new-tag-name',
                  ]);
                }}
                className="min-h-6 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => handleSaveEdit(tag)}
                className="min-h-6 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
              >
                저장
              </button>
            </div>
          </div>

          {editingDraft.error ? (
            <p role="alert" className="text-[11px] font-medium text-red-600">
              {editingDraft.error}
            </p>
          ) : null}
        </div>
      );
    }

    return (
      <div
        key={tag.id}
        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/90 px-3 py-2"
      >
        <TagBadge tag={tag} showDot />
        <div className="flex shrink-0 items-center gap-2 text-[11.5px] font-medium text-slate-500">
          <button
            type="button"
            data-tag-edit-btn={tag.id}
            onClick={() =>
              setEditingDraft({
                tagId: tag.id,
                name: tag.name,
                color: tag.color,
                error: null,
              })
            }
            className="inline-flex min-h-6 items-center gap-1 rounded px-1.5 hover:bg-slate-200/60 hover:text-slate-900"
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
            <span>이름·색상 수정</span>
          </button>
          <button
            type="button"
            onClick={() => setDeletingTag(tag)}
            className="inline-flex min-h-6 items-center gap-1 rounded px-1.5 text-red-600 hover:bg-red-50 hover:text-red-700"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            <span>삭제</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Top Header */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 md:min-h-14.5 md:gap-3 md:px-6 md:py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-mobile-menu-trigger="true"
            onClick={toggleSidebarCollapsed}
            aria-label="사이드바 메뉴 열기"
            aria-expanded={!sidebarCollapsed}
            className="inline-flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 md:hidden"
          >
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          </button>
          <h1
            data-view-heading="true"
            tabIndex={-1}
            className="flex items-center gap-2 text-base font-bold tracking-tight text-slate-900 outline-none"
          >
            <TagIcon className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <span>태그 관리</span>
          </h1>
          <span className="hidden text-xs text-slate-500 sm:inline">
            태그의 적용 범위(전역 · 워크스페이스 · 보드)와 색상을 통합 관리합니다.
          </span>
        </div>

        {activeBoard ? (
          <button
            type="button"
            onClick={returnToBoardView}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>직전 보드로 돌아가기 ({activeBoard.name})</span>
          </button>
        ) : null}
      </header>

      <section className="kb-surface-enter flex flex-1 flex-col gap-4 overflow-y-auto p-3 md:p-6">
        {/* New Tag Creation Form */}
        <form
          data-tour="tag-create-bar"
          onSubmit={handleCreateSubmit}
          className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Scope Picker */}
            <div className="flex min-w-0 max-w-full items-center gap-2">
              <label
                htmlFor="tag-scope-select"
                className="shrink-0 text-xs font-bold text-slate-700"
              >
                적용 범위
              </label>
              <select
                id="tag-scope-select"
                value={currentScopeEncoded}
                onChange={(e) => handleScopeSelectChange(e.target.value)}
                className="min-w-0 max-w-full truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                <option value="global">전역 태그 (모든 워크스페이스·보드)</option>
                {orderedWorkspaces.length > 0 ? (
                  <optgroup label="워크스페이스 단위 태그">
                    {orderedWorkspaces.map((ws) => (
                      <option key={ws.id} value={`ws:${ws.id}`}>
                        워크스페이스: {ws.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {orderedBoards.length > 0 ? (
                  <optgroup label="보드 단위 태그">
                    {orderedBoards.map((bd) => {
                      const wsName =
                        orderedWorkspaces.find((w) => w.id === bd.workspaceId)
                          ?.name ?? '';
                      return (
                        <option key={bd.id} value={`bd:${bd.id}`}>
                          보드: {wsName} / {bd.name}
                        </option>
                      );
                    })}
                  </optgroup>
                ) : null}
              </select>
            </div>

            {/* Tag Name Input */}
            <div className="flex items-center gap-2">
              <label
                htmlFor="new-tag-name"
                className="text-xs font-bold text-slate-700"
              >
                태그 이름
              </label>
              <input
                id="new-tag-name"
                type="text"
                value={newTagName}
                onChange={(e) => {
                  setNewTagName(e.target.value);
                  setCreateError(null);
                }}
                placeholder="새 태그 이름..."
                className="w-40 rounded-lg border border-slate-200 bg-white px-2.75 py-1.5 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* Color Swatches & Custom #HEX Picker */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700">색상</span>
              <div className="flex items-center gap-1.5">
                {PRESET_TAG_COLORS.map((hex) => {
                  const selected = normalizeHexColor(newTagColor) === hex;
                  const swatchStyle = {
                    backgroundColor: hex,
                    '--swatch-bg': hex,
                  } as CSSProperties;

                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setNewTagColor(hex)}
                      style={swatchStyle}
                      aria-label={`프리셋 색상 ${describePresetHexColor(hex)}`}
                      className={`dynamic-swatch-fg flex h-6 w-6 items-center justify-center rounded-full transition-transform ${
                        selected
                          ? 'scale-110 ring-2 ring-indigo-600 ring-offset-2'
                          : 'hover:scale-105'
                      }`}
                    >
                      {selected ? <Check className="h-3 w-3" /> : null}
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex min-h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.25 py-1 focus-within:border-indigo-500 focus-within:bg-white">
                <input
                  type="color"
                  aria-label="새 태그 색상 선택기"
                  value={normalizeHexColor(newTagColor) ?? '#2563EB'}
                  onChange={(e) => {
                    setNewTagColor(e.target.value.toUpperCase());
                    setCreateError(null);
                  }}
                  className="h-5 w-6 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                />
                <input
                  type="text"
                  aria-label="새 태그 색상 HEX 코드"
                  value={newTagColor}
                  maxLength={7}
                  placeholder="#2563EB"
                  onChange={(e) => {
                    setNewTagColor(e.target.value.toUpperCase());
                    setCreateError(null);
                  }}
                  className="w-16 bg-transparent font-mono text-[11px] font-semibold text-slate-700 uppercase focus:outline-none"
                />
              </div>

              {newTagName.trim() ? (
                <TagBadge
                  tag={{
                    name: newTagName.trim(),
                    color: normalizeHexColor(newTagColor) ?? '#2563EB',
                  }}
                  showDot
                />
              ) : null}
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-1.25 rounded-lg bg-indigo-600 px-3.5 py-1.75 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>태그 추가</span>
            </button>
          </div>

          {createError ? (
            <p role="alert" className="text-xs font-medium text-red-600">
              {createError}
            </p>
          ) : null}
        </form>

        {/* 3 Scope Columns */}
        <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
          {/* 1. Global Tags */}
          <div
            className={`flex flex-col overflow-hidden rounded-xl border bg-white shadow-2xs ${
              scopeMode === 'global'
                ? 'border-indigo-300'
                : 'border-slate-200'
            }`}
          >
            <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3.5">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">전역 태그</h2>
                <span className="rounded-full bg-slate-200/90 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                  {globalTags.length}
                </span>
              </div>
              <p className="text-[11.5px] text-slate-500">
                모든 워크스페이스·보드에서 공통 사용 가능한 태그
              </p>
            </div>
            <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-4">
              {globalTags.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  등록된 전역 태그가 없습니다.
                </p>
              ) : (
                globalTags.map(renderTagRow)
              )}
            </div>
          </div>

          {/* 2. Workspace Tags */}
          <div
            className={`flex flex-col overflow-hidden rounded-xl border bg-white shadow-2xs ${
              scopeMode === 'workspace'
                ? 'border-indigo-300'
                : 'border-slate-200'
            }`}
          >
            <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3.5">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  워크스페이스 태그
                </h2>
                <span className="rounded-full bg-slate-200/90 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                  {workspaceTags.length}
                </span>
              </div>
              <p className="text-[11.5px] text-slate-500">
                선택한 워크스페이스 소속 보드에서 공유되는 태그
              </p>
              <select
                aria-label="조회할 워크스페이스 선택"
                value={resolvedInspectWsId}
                onChange={(e) => {
                  const wsId = e.target.value;
                  setInspectWsId(wsId);
                  const firstBd = orderedBoards.find(
                    (b) => b.workspaceId === wsId,
                  );
                  setInspectBoardId(firstBd?.id ?? '');
                }}
                disabled={orderedWorkspaces.length === 0}
                className="mt-2.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
              >
                {orderedWorkspaces.length === 0 ? (
                  <option value="">워크스페이스 없음</option>
                ) : (
                  orderedWorkspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-4">
              {workspaceTags.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  이 워크스페이스에 등록된 태그가 없습니다.
                </p>
              ) : (
                workspaceTags.map(renderTagRow)
              )}
            </div>
          </div>

          {/* 3. Board Tags */}
          <div
            className={`flex flex-col overflow-hidden rounded-xl border bg-white shadow-2xs ${
              scopeMode === 'board'
                ? 'border-indigo-300'
                : 'border-slate-200'
            }`}
          >
            <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3.5">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">보드 태그</h2>
                <span className="rounded-full bg-slate-200/90 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                  {boardTags.length}
                </span>
              </div>
              <p className="text-[11.5px] text-slate-500">
                선택한 특정 칸반 보드 안에서만 사용하는 전용 태그
              </p>
              <select
                aria-label="조회할 보드 선택"
                value={resolvedInspectBoard?.id ?? ''}
                onChange={(e) => {
                  const bdId = e.target.value;
                  const target = orderedBoards.find((b) => b.id === bdId);
                  if (target) {
                    setInspectWsId(target.workspaceId);
                    setInspectBoardId(target.id);
                  }
                }}
                disabled={orderedBoards.length === 0}
                className="mt-2.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
              >
                {orderedBoards.length === 0 ? (
                  <option value="">보드 없음</option>
                ) : (
                  <>
                    {!resolvedInspectBoard ? (
                      <option value="">
                        현재 워크스페이스에 보드 없음 — 조회할 보드 선택...
                      </option>
                    ) : null}
                    {orderedBoards.map((bd) => {
                      const wsName =
                        orderedWorkspaces.find((w) => w.id === bd.workspaceId)
                          ?.name ?? '';
                      return (
                        <option key={bd.id} value={bd.id}>
                          {wsName} / {bd.name}
                        </option>
                      );
                    })}
                  </>
                )}
              </select>
            </div>
            <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-4">
              {boardTags.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  이 보드에 등록된 전용 태그가 없습니다.
                </p>
              ) : (
                boardTags.map(renderTagRow)
              )}
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={deletingTag !== null}
        title="태그 삭제"
        description={
          deletingTag
            ? deletingTagUsageCount > 0
              ? `"${deletingTag.name}" 태그를 삭제하시겠습니까? 현재 ${deletingTagUsageCount}개의 카드에 부착되어 있으며, 삭제 시 모든 카드에서 해당 태그가 함께 해제됩니다.`
              : `"${deletingTag.name}" 태그를 삭제하시겠습니까?`
            : ''
        }
        confirmLabel="태그 삭제"
        onCancel={() => setDeletingTag(null)}
        onConfirm={() => {
          if (deletingTag) {
            dispatch({ type: 'DELETE_TAG', tagId: deletingTag.id });
          }
          setDeletingTag(null);
          focusFallbackAfterRemoval([
            '[data-tag-edit-btn]',
            '#new-tag-name',
            '[data-view-heading="true"]',
          ]);
        }}
      />
    </div>
  );
}
