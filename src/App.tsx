import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, PanelLeftOpen, Plus } from 'lucide-react';
import { BoardView } from './components/board/BoardView';
import { CardDetailModal } from './components/card-modal/CardDetailModal';
import { Sidebar } from './components/layout/Sidebar';
import { InitialSetupWizard } from './components/setup/InitialSetupWizard';
import { TagManagementView } from './components/tags/TagManagementView';
import { OnboardingTutorial } from './components/tutorial/OnboardingTutorial';
import { InlineTextInput } from './components/ui/InlineTextInput';
import { AppErrorBoundary } from './components/ui/AppErrorBoundary';
import { createId } from './domain/id';
import { sortByOrder } from './domain/orderRules';
import { KanbanProvider } from './state/KanbanContext';
import { useKanban } from './state/useKanban';

function KanbanWorkspaceShell() {
  const {
    data,
    isHydrated,
    activeView,
    activeBoard,
    sidebarCollapsed,
    isTutorialOpen,
    storageStatus,
    storageErrorMessage,
    dispatch,
    selectBoard,
    toggleSidebarCollapsed,
    collapseSidebar,
    exportBackupJson,
  } = useKanban();

  const [isAddingFirstWorkspace, setIsAddingFirstWorkspace] = useState(false);
  const [isAddingFirstBoard, setIsAddingFirstBoard] = useState(false);
  const [emptyStateWorkspaceId, setEmptyStateWorkspaceId] =
    useState<string>('');
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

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
      // Auto-collapse when crossing into mobile viewport so narrowing a desktop window never slams a modal drawer over `<main inert>`
      if (event.matches) {
        collapseSidebar();
      }
    };
    setIsNarrowViewport(mql.matches);
    mql.addEventListener('change', handleMediaChange);
    return () => mql.removeEventListener('change', handleMediaChange);
  }, [collapseSidebar]);

  const orderedWorkspaces = useMemo(
    () => sortByOrder(data.workspaces),
    [data.workspaces],
  );
  const firstWorkspace = orderedWorkspaces[0];
  const targetEmptyWorkspace =
    orderedWorkspaces.find((ws) => ws.id === emptyStateWorkspaceId) ??
    firstWorkspace;

  if (!isHydrated) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        로컬 저장소 데이터를 불러오는 중...
      </div>
    );
  }

  const isMobileDrawerOpen =
    isNarrowViewport && !sidebarCollapsed && !isTutorialOpen;

  return (
    <div className="flex h-full overflow-hidden bg-slate-50">
      <Sidebar />

      <main
        inert={isMobileDrawerOpen ? true : undefined}
        className="flex min-w-0 flex-1 flex-col overflow-hidden"
      >
        {storageStatus === 'error' && storageErrorMessage ? (
          <div
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800"
          >
            <span className="flex items-center gap-1.5">
              <AlertTriangle
                className="h-3.75 w-3.75 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <span>{storageErrorMessage}</span>
            </span>
            <button
              type="button"
              onClick={exportBackupJson}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 text-[11px] font-bold text-red-700 shadow-2xs hover:bg-red-100/60"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>JSON 내보내기</span>
            </button>
          </div>
        ) : null}

        {activeView === 'tags' ? (
          <TagManagementView />
        ) : activeBoard ? (
          <BoardView board={activeBoard} />
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-slate-200 bg-white px-3 md:hidden">
              <button
                type="button"
                data-mobile-menu-trigger="true"
                onClick={toggleSidebarCollapsed}
                aria-label="사이드바 메뉴 열기"
                aria-expanded={!sidebarCollapsed}
                className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              >
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="text-sm font-bold text-slate-900">
                Kanban Workspace
              </span>
            </header>

            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <h1
                data-view-heading="true"
                tabIndex={-1}
                className="text-sm font-medium text-slate-600 outline-none"
              >
                {firstWorkspace
                  ? '선택된 보드가 없습니다. 새 보드를 추가해 시작하세요.'
                  : '등록된 워크스페이스가 없습니다. 새 워크스페이스를 추가해 시작하세요.'}
              </h1>
              {targetEmptyWorkspace ? (
                <div className="flex flex-col items-center gap-2.5">
                  {orderedWorkspaces.length > 1 ? (
                    <div className="flex items-center gap-2 text-xs">
                      <label
                        htmlFor="empty-board-ws-select"
                        className="font-semibold text-slate-600"
                      >
                        소속 워크스페이스
                      </label>
                      <select
                        id="empty-board-ws-select"
                        value={targetEmptyWorkspace.id}
                        onChange={(e) => setEmptyStateWorkspaceId(e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.25 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                      >
                        {orderedWorkspaces.map((ws) => (
                          <option key={ws.id} value={ws.id}>
                            {ws.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  {isAddingFirstBoard ? (
                    <div className="w-full max-w-xs rounded-xl border border-indigo-200 bg-white p-3 shadow-xs">
                      <InlineTextInput
                        placeholder="새 보드 이름..."
                        onSave={(name) => {
                          const id = createId('bd');
                          dispatch({
                            type: 'ADD_BOARD',
                            id,
                            workspaceId: targetEmptyWorkspace.id,
                            name,
                          });
                          selectBoard(id);
                          setIsAddingFirstBoard(false);
                        }}
                        onCancel={() => setIsAddingFirstBoard(false)}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsAddingFirstBoard(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {orderedWorkspaces.length > 1
                          ? `"${targetEmptyWorkspace.name}"에 새 보드 추가`
                          : '새 보드 추가'}
                      </span>
                    </button>
                  )}
                </div>
              ) : isAddingFirstWorkspace ? (
                <div className="w-full max-w-xs rounded-xl border border-indigo-200 bg-white p-3 shadow-xs">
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
                      setIsAddingFirstWorkspace(false);
                    }}
                    onCancel={() => setIsAddingFirstWorkspace(false)}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAddingFirstWorkspace(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>새 워크스페이스 추가</span>
                </button>
              )}
            </div>
          </div>
        )}
      </main>
      <CardDetailModal />
      <InitialSetupWizard />
      <OnboardingTutorial />
    </div>
  );
}

export function App() {
  return (
    <AppErrorBoundary>
      <KanbanProvider>
        <KanbanWorkspaceShell />
      </KanbanProvider>
    </AppErrorBoundary>
  );
}
