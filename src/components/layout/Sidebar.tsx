import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FolderSync,
  HelpCircle,
  Kanban,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Tag as TagIcon,
  Trash2,
  Unlink,
  Upload,
  Wand2,
} from 'lucide-react';
import { validateAndParseBackupJson } from '../../domain/backupSchema';
import { createId } from '../../domain/id';
import { sortByOrder } from '../../domain/orderRules';
import type { Board, KanbanData, Workspace } from '../../domain/types';
import { focusFallbackAfterRemoval } from '../../infrastructure/focusUtils';
import { useKanban } from '../../state/useKanban';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { InlineTextInput } from '../ui/InlineTextInput';

type PendingConfirm =
  | { readonly kind: 'delete-workspace'; readonly workspace: Workspace }
  | { readonly kind: 'delete-board'; readonly board: Board }
  | { readonly kind: 'import-json'; readonly nextData: KanbanData }
  | { readonly kind: 'reset-for-initial-setup' }
  | { readonly kind: 'reset-all-data' };

export function Sidebar() {
  const {
    data,
    activeView,
    activeBoardId,
    sidebarCollapsed,
    isTutorialOpen,
    requiresResetForInitialSetup,
    localFileSync,
    dispatch,
    selectBoard,
    openTagManagement,
    toggleSidebarCollapsed,
    startTutorial,
    openInitialSetup,
    resetAndStartInitialSetup,
    resetAllSiteData,
    resetBoardFilter,
    replaceAllDataAuthoritatively,
    exportBackupJson,
    connectLocalSyncFile,
    resumeLocalSyncPermission,
    disconnectLocalSyncFile,
  } = useKanban();

  const [isAddingWorkspace, setIsAddingWorkspace] = useState(false);
  const [editingWorkspaceId, setEditingWorkspaceId] = useState<string | null>(
    null,
  );
  const [addingBoardForWsId, setAddingBoardForWsId] = useState<string | null>(
    null,
  );
  const [editingBoardId, setEditingBoardId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null,
  );
  const [importError, setImportError] = useState<string | null>(null);
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeDrawerButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasMobileOverlayOpenRef = useRef(false);
  const prevDesktopCollapsedRef = useRef(sidebarCollapsed);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mql = window.matchMedia('(max-width: 767.98px)');
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setIsNarrowViewport(event.matches);
    };
    setIsNarrowViewport(mql.matches);
    mql.addEventListener('change', handleMediaChange);
    return () => mql.removeEventListener('change', handleMediaChange);
  }, []);

  const isMobileOverlayDrawer =
    isNarrowViewport && !sidebarCollapsed && !isTutorialOpen;

  // Manage focus into and out of the mobile overlay drawer (`role="dialog" aria-modal="true"`)
  useEffect(() => {
    const wasOpen = wasMobileOverlayOpenRef.current;
    wasMobileOverlayOpenRef.current = isMobileOverlayDrawer;

    if (!wasOpen && isMobileOverlayDrawer) {
      window.requestAnimationFrame(() => {
        closeDrawerButtonRef.current?.focus();
      });
    } else if (wasOpen && !isMobileOverlayDrawer) {
      focusFallbackAfterRemoval([
        '[data-mobile-menu-trigger="true"]',
        '[data-view-heading="true"]',
      ]);
    }
  }, [isMobileOverlayDrawer]);

  // Preserve keyboard focus across desktop sidebar collapse / expand rail swap
  useEffect(() => {
    const prevCollapsed = prevDesktopCollapsedRef.current;
    prevDesktopCollapsedRef.current = sidebarCollapsed;
    if (isNarrowViewport || isTutorialOpen || prevCollapsed === sidebarCollapsed) {
      return;
    }
    window.requestAnimationFrame(() => {
      if (
        typeof document !== 'undefined' &&
        (document.activeElement === null ||
          document.activeElement === document.body)
      ) {
        if (sidebarCollapsed) {
          expandButtonRef.current?.focus();
        } else {
          closeDrawerButtonRef.current?.focus();
        }
      }
    });
  }, [sidebarCollapsed, isNarrowViewport, isTutorialOpen]);

  useEffect(() => {
    if (!isMobileOverlayDrawer || pendingConfirm !== null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      toggleSidebarCollapsed();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isMobileOverlayDrawer, pendingConfirm, toggleSidebarCollapsed]);

  const orderedWorkspaces = sortByOrder(data.workspaces);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setImportError(null);
    const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportError('백업 파일 크기가 너무 큽니다. (최대 25MB 이하 JSON 파일만 지원)');
      return;
    }

    let rawText: string;
    try {
      rawText = await file.text();
    } catch {
      setImportError('선택한 파일을 읽지 못했습니다. 파일 권한 또는 손상 여부를 확인해 주세요.');
      return;
    }

    const parsed = validateAndParseBackupJson(rawText);

    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }

    setPendingConfirm({ kind: 'import-json', nextData: parsed.data });
  };

  const handleManualInitialSetupClick = () => {
    if (requiresResetForInitialSetup) {
      setPendingConfirm({ kind: 'reset-for-initial-setup' });
    } else {
      openInitialSetup();
    }
  };

  return (
    <>
      {sidebarCollapsed ? (
        <aside
          aria-label="사이드바 빠른 메뉴"
          className="hidden h-full w-13 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-white py-3 md:flex"
        >
          <div className="flex flex-col items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <Kanban className="h-4 w-4" aria-hidden="true" />
            </div>
            <button
              ref={expandButtonRef}
              type="button"
              onClick={toggleSidebarCollapsed}
              title="사이드바 펼치기"
              aria-label="사이드바 펼치기"
              aria-expanded={false}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={handleManualInitialSetupClick}
              title="초기 설정 (전체 초기화 후 진행)"
              aria-label="초기 설정"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50"
            >
              <Wand2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={startTutorial}
              title="튜토리얼 다시 보기"
              aria-label="튜토리얼 다시 보기"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={openTagManagement}
              title="태그 관리"
              aria-label="태그 관리"
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                activeView === 'tags'
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <TagIcon className="h-4 w-4" />
            </button>
          </div>
        </aside>
      ) : (
        <>
          {isMobileOverlayDrawer ? (
            <div
              aria-hidden="true"
              onClick={toggleSidebarCollapsed}
              className="fixed inset-0 z-30 bg-slate-900/35 backdrop-blur-[1px] md:hidden"
            />
          ) : null}
          <aside
            role={isMobileOverlayDrawer ? 'dialog' : undefined}
            aria-modal={isMobileOverlayDrawer ? true : undefined}
            aria-label="워크스페이스 내비게이션"
            className="fixed inset-y-0 left-0 z-40 flex h-full w-64 shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white shadow-2xl md:static md:z-auto md:shadow-none"
          >
        {/* Brand Header */}
        <div className="flex h-14.5 shrink-0 items-center justify-between border-b border-slate-100 px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <Kanban className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="text-[14.5px] font-bold tracking-tight text-slate-900">
              Kanban Workspace
            </span>
          </div>
          <button
            ref={closeDrawerButtonRef}
            type="button"
            onClick={toggleSidebarCollapsed}
            title="사이드바 접기"
            aria-label="사이드바 접기"
            aria-expanded={true}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Workspaces & Boards Tree */}
        <div
          data-tour="sidebar-workspaces"
          className="min-h-44 flex-1 overflow-y-auto px-3 py-4"
        >
          <div className="mb-2.5 flex items-center justify-between px-1.5">
            <span className="text-[11px] font-bold text-slate-500">
              워크스페이스
            </span>
            <button
              type="button"
              onClick={() => setIsAddingWorkspace(true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50"
            >
              <Plus className="h-3 w-3" />
              <span>추가</span>
            </button>
          </div>

          {isAddingWorkspace ? (
            <div className="mb-2.5 rounded-lg border border-indigo-200 bg-indigo-50/50 p-2">
              <InlineTextInput
                placeholder="새 워크스페이스 이름..."
                onSave={(name) => {
                  const newBoardId = createId('bd');
                  dispatch({
                    type: 'ADD_WORKSPACE',
                    name,
                    initialBoardId: newBoardId,
                  });
                  selectBoard(newBoardId);
                  setIsAddingWorkspace(false);
                }}
                onCancel={() => setIsAddingWorkspace(false)}
              />
            </div>
          ) : null}

          {orderedWorkspaces.length === 0 && !isAddingWorkspace ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-6 text-center text-xs text-slate-500">
              등록된 워크스페이스가 없습니다.
              <button
                type="button"
                onClick={() => setIsAddingWorkspace(true)}
                className="mt-2 block w-full rounded-lg bg-indigo-600 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                + 새 워크스페이스 추가
              </button>
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5">
            {orderedWorkspaces.map((ws) => {
              const wsBoards = sortByOrder(
                data.boards.filter((b) => b.workspaceId === ws.id),
              );
              const isEditingWs = editingWorkspaceId === ws.id;

              return (
                <div
                  key={ws.id}
                  className="rounded-xl border border-slate-100 bg-slate-50/80 p-1.5"
                >
                  <div className="group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5">
                    {isEditingWs ? (
                      <InlineTextInput
                        initialValue={ws.name}
                        restoreInitialWhenEmpty
                        onSave={(name) => {
                          dispatch({
                            type: 'RENAME_WORKSPACE',
                            workspaceId: ws.id,
                            name,
                          });
                          setEditingWorkspaceId(null);
                        }}
                        onCancel={() => setEditingWorkspaceId(null)}
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-expanded={!ws.collapsed}
                          aria-controls={`ws-boards-${ws.id}`}
                          onClick={() =>
                            dispatch({
                              type: 'TOGGLE_WORKSPACE_COLLAPSE',
                              workspaceId: ws.id,
                            })
                          }
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[13px] font-bold text-slate-900"
                        >
                          <ChevronDown
                            aria-hidden="true"
                            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                              ws.collapsed ? '-rotate-90' : 'rotate-0'
                            }`}
                          />
                          <span className="truncate">{ws.name}</span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5 text-slate-500 opacity-85 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => setEditingWorkspaceId(ws.id)}
                            title="워크스페이스 이름 수정"
                            aria-label={`${ws.name} 이름 수정`}
                            className="inline-flex min-h-6 min-w-6 items-center justify-center rounded hover:bg-slate-200/70 hover:text-slate-700"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingConfirm({
                                kind: 'delete-workspace',
                                workspace: ws,
                              })
                            }
                            title="워크스페이스 삭제"
                            aria-label={`${ws.name} 삭제`}
                            className="inline-flex min-h-6 min-w-6 items-center justify-center rounded hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  <div
                    id={`ws-boards-${ws.id}`}
                    inert={ws.collapsed ? true : undefined}
                    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                      ws.collapsed
                        ? 'invisible grid-rows-[0fr] opacity-0'
                        : 'mt-1 grid-rows-[1fr] opacity-100'
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="flex flex-col gap-0.5 pl-3">
                      {wsBoards.map((board) => {
                        const isBoardSelected =
                          activeView === 'board' && activeBoardId === board.id;
                        const isEditingBoard = editingBoardId === board.id;

                        if (isEditingBoard) {
                          return (
                            <div key={board.id} className="px-1 py-0.5">
                              <InlineTextInput
                                initialValue={board.name}
                                restoreInitialWhenEmpty
                                onSave={(name) => {
                                  dispatch({
                                    type: 'RENAME_BOARD',
                                    boardId: board.id,
                                    name,
                                  });
                                  setEditingBoardId(null);
                                }}
                                onCancel={() => setEditingBoardId(null)}
                              />
                            </div>
                          );
                        }

                        return (
                          <div
                            key={board.id}
                            className={`group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[12.5px] transition-all duration-150 ${
                              isBoardSelected
                                ? 'bg-indigo-50 font-bold text-indigo-700 shadow-2xs'
                                : 'font-medium text-slate-600 hover:translate-x-0.5 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => selectBoard(board.id)}
                              className="min-w-0 flex-1 truncate text-left"
                            >
                              {board.name}
                            </button>
                            <div
                              className={`ml-1 flex shrink-0 items-center gap-0.5 transition-opacity ${
                                isBoardSelected
                                  ? 'opacity-90'
                                  : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-80'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingBoardId(board.id);
                                }}
                                title="보드 이름 수정"
                                aria-label={`${board.name} 이름 수정`}
                                className="inline-flex min-h-6 min-w-6 items-center justify-center rounded hover:bg-white/80"
                              >
                                <Pencil className="h-3 w-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPendingConfirm({
                                    kind: 'delete-board',
                                    board,
                                  });
                                }}
                                title="보드 삭제"
                                aria-label={`${board.name} 삭제`}
                                className="inline-flex min-h-6 min-w-6 items-center justify-center rounded hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {addingBoardForWsId === ws.id ? (
                        <div className="kb-surface-enter px-1 py-1">
                          <InlineTextInput
                            placeholder="새 보드 이름..."
                            onSave={(name) => {
                              const newBoardId = createId('bd');
                              dispatch({
                                type: 'ADD_BOARD',
                                id: newBoardId,
                                workspaceId: ws.id,
                                name,
                              });
                              selectBoard(newBoardId);
                              setAddingBoardForWsId(null);
                            }}
                            onCancel={() => setAddingBoardForWsId(null)}
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAddingBoardForWsId(ws.id)}
                          className="mt-0.5 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>새 보드 추가</span>
                        </button>
                      )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Sticky Footer: Tag Management, Tutorial Replay & JSON Backup/Restore */}
        <div
          data-tour="sidebar-footer"
          className="flex shrink-0 flex-col gap-2 border-t border-slate-200 bg-white p-3"
        >
          <button
            type="button"
            onClick={openTagManagement}
            className={`flex items-center justify-between rounded-lg border px-3 py-2 text-[13px] font-semibold shadow-2xs transition-colors ${
              activeView === 'tags'
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2">
              <TagIcon className="h-3.5 w-3.5" />
              <span>태그 관리</span>
            </span>
            <span className="text-[11px] font-medium text-slate-500">
              전역 · WS · 보드
            </span>
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleManualInitialSetupClick}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.75 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700"
            >
              <Wand2 className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span className="truncate">초기 설정</span>
            </button>
            <button
              type="button"
              onClick={startTutorial}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.75 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700"
            >
              <HelpCircle className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span className="truncate">튜토리얼</span>
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-slate-500">
              브라우저 데이터 백업 · 자동 연결 · 초기화
            </div>

            {/* Real-time Local JSON File Auto-Sync Section */}
            <div className="mb-1.5">
              {localFileSync.status === 'synced' ||
              localFileSync.status === 'syncing' ? (
                <div className="flex flex-col gap-1 rounded-md border border-emerald-200 bg-emerald-50/75 px-2.25 py-1.75">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex min-w-0 items-center gap-1.25 text-[11px] font-bold text-emerald-800">
                      {localFileSync.status === 'syncing' ? (
                        <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-emerald-600" />
                      ) : (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" />
                      )}
                      <span className="truncate" title={localFileSync.fileName ?? ''}>
                        {localFileSync.fileName}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void disconnectLocalSyncFile();
                      }}
                      title="로컬 파일 자동 연결 해제"
                      className="inline-flex min-h-6 shrink-0 items-center gap-0.75 rounded border border-emerald-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-red-600"
                    >
                      <Unlink className="h-2.75 w-2.75" />
                      <span>해제</span>
                    </button>
                  </div>
                  <div className="text-[10px] font-medium text-emerald-700">
                    {localFileSync.status === 'syncing'
                      ? '로컬 파일에 변경사항 자동 저장 중...'
                      : localFileSync.lastSyncedAt
                        ? `실시간 자동 동기화 중 · ${new Date(localFileSync.lastSyncedAt).toTimeString().slice(0, 8)} 저장됨`
                        : '실시간 로컬 파일 자동 동기화 활성'}
                  </div>
                </div>
              ) : localFileSync.status === 'permission-needed' ? (
                <div className="flex flex-col gap-1.25 rounded-md border border-amber-200 bg-amber-50/80 p-2">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="truncate text-[11px] font-bold text-amber-900"
                      title={localFileSync.fileName ?? ''}
                    >
                      {localFileSync.fileName}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void disconnectLocalSyncFile();
                      }}
                      className="inline-flex min-h-6 shrink-0 items-center rounded px-1.5 text-[10.5px] font-semibold text-amber-700 hover:underline"
                    >
                      해제
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void resumeLocalSyncPermission();
                    }}
                    className="flex w-full items-center justify-center gap-1 rounded bg-amber-600 py-1 text-[10.5px] font-semibold text-white hover:bg-amber-700"
                  >
                    <FolderSync className="h-3 w-3" />
                    <span>권한 허용 후 자동 저장 재개</span>
                  </button>
                </div>
              ) : localFileSync.status === 'error' ? (
                <div
                  role="alert"
                  className="flex flex-col gap-1.25 rounded-md border border-red-200 bg-red-50 p-2"
                >
                  <div className="text-[10.5px] leading-snug font-medium text-red-700">
                    {localFileSync.errorMessage ??
                      '로컬 파일 동기화에 실패했습니다.'}
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        void connectLocalSyncFile();
                      }}
                      className="flex-1 rounded border border-red-200 bg-white py-1 text-[10.5px] font-semibold text-red-700 hover:bg-red-100/50"
                    >
                      파일 다시 선택
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void disconnectLocalSyncFile();
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      해제
                    </button>
                  </div>
                </div>
              ) : localFileSync.status === 'disconnected' ? (
                <button
                  type="button"
                  onClick={() => {
                    void connectLocalSyncFile();
                  }}
                  className="flex w-full items-center justify-center gap-1.25 rounded-md border border-indigo-200 bg-indigo-50/70 py-1.5 text-[10.5px] font-semibold text-indigo-700 shadow-2xs transition-colors hover:bg-indigo-100/80"
                >
                  <FolderSync className="h-3 w-3" />
                  <span>로컬 파일 자동 연결 (.json)</span>
                </button>
              ) : (
                <div className="rounded-md border border-slate-200 bg-white px-2 py-1.25 text-center text-[10px] font-medium text-slate-500">
                  현재 브라우저는 로컬 파일 자동 연결을 지원하지 않습니다
                </div>
              )}
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={exportBackupJson}
                className="flex flex-1 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white py-1.5 text-[10.5px] font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50"
              >
                <Download className="h-3 w-3" />
                <span>JSON 내보내기</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white py-1.5 text-[10.5px] font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50"
              >
                <Upload className="h-3 w-3" />
                <span>JSON 가져오기</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  void handleFileChange(e);
                }}
                className="hidden"
              />
            </div>
            <button
              type="button"
              onClick={() => setPendingConfirm({ kind: 'reset-all-data' })}
              className="mt-1.5 flex w-full items-center justify-center gap-1.25 rounded-md border border-red-200/90 bg-white py-1.5 text-[10.5px] font-semibold text-red-600 shadow-2xs transition-colors hover:border-red-300 hover:bg-red-50"
            >
              <RotateCcw className="h-3 w-3" />
              <span>전체 데이터 초기화</span>
            </button>
            {importError ? (
              <div
                role="alert"
                className="mt-2 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] leading-snug text-red-700"
              >
                {importError}
              </div>
            ) : null}
          </div>
        </div>
      </aside>
        </>
      )}

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={pendingConfirm?.kind === 'delete-workspace'}
        title="워크스페이스 삭제"
        description={
          pendingConfirm?.kind === 'delete-workspace'
            ? `"${pendingConfirm.workspace.name}" 워크스페이스를 삭제하시겠습니까? 하위 보드, 라인, 카드 및 해당 범위의 태그가 모두 함께 삭제됩니다.`
            : ''
        }
        confirmLabel="함께 삭제"
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm?.kind === 'delete-workspace') {
            dispatch({
              type: 'DELETE_WORKSPACE',
              workspaceId: pendingConfirm.workspace.id,
            });
          }
          setPendingConfirm(null);
          focusFallbackAfterRemoval(['[data-view-heading="true"]']);
        }}
      />

      <ConfirmDialog
        open={pendingConfirm?.kind === 'delete-board'}
        title="보드 삭제"
        description={
          pendingConfirm?.kind === 'delete-board'
            ? `"${pendingConfirm.board.name}" 보드를 삭제하시겠습니까? 보드 내 모든 라인, 카드 및 보드 전용 태그가 함께 삭제됩니다.`
            : ''
        }
        confirmLabel="함께 삭제"
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm?.kind === 'delete-board') {
            dispatch({
              type: 'DELETE_BOARD',
              boardId: pendingConfirm.board.id,
            });
          }
          setPendingConfirm(null);
          focusFallbackAfterRemoval(['[data-view-heading="true"]']);
        }}
      />

      <ConfirmDialog
        open={pendingConfirm?.kind === 'import-json'}
        title="JSON 백업 데이터 복원"
        description={
          localFileSync.fileName &&
          (localFileSync.status === 'synced' ||
            localFileSync.status === 'syncing')
            ? `기존 브라우저 데이터가 선택한 JSON 백업 파일의 내용으로 모두 교체되며, 현재 자동 연결된 로컬 파일("${localFileSync.fileName}")에도 복원된 데이터가 동기화됩니다. 계속하시겠습니까?`
            : '기존 브라우저 데이터가 선택한 JSON 백업 파일의 내용으로 모두 교체됩니다. 계속하시겠습니까?'
        }
        confirmLabel="전체 덮어쓰기"
        variant="primary"
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm?.kind === 'import-json') {
            replaceAllDataAuthoritatively(pendingConfirm.nextData);
            resetBoardFilter();
          }
          setPendingConfirm(null);
        }}
      />
      <ConfirmDialog
        open={pendingConfirm?.kind === 'reset-for-initial-setup'}
        title="전체 초기화 후 초기 설정 진행"
        description="이미 초기 설정을 마쳤거나 작성된 데이터가 있습니다. 초기 설정을 수동으로 다시 진행하려면 브라우저의 모든 데이터를 먼저 초기화해야 합니다(연결된 로컬 자동 백업 파일이 있다면 덮어써지지 않도록 먼저 연결이 해제됩니다). 전체 초기화 후 초기 설정을 시작하시겠습니까?"
        confirmLabel="초기화 후 초기 설정"
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          setPendingConfirm(null);
          resetAndStartInitialSetup();
        }}
      />
      <ConfirmDialog
        open={pendingConfirm?.kind === 'reset-all-data'}
        title="사이트 전체 데이터 초기화"
        description="브라우저에 저장된 모든 워크스페이스, 보드, 카드, 태그 및 설정을 삭제하고 사이트에 처음 접속했을 때의 초기 상태로 되돌립니다(연결된 로컬 자동 백업 파일이 있다면 덮어써지지 않도록 먼저 연결이 해제됩니다). 초기화하시겠습니까?"
        confirmLabel="초기화 실행"
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          setPendingConfirm(null);
          resetAllSiteData();
        }}
      />
    </>
  );
}
