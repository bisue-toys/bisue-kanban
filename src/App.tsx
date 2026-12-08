import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { BoardView } from './components/board/BoardView';
import { CardDetailModal } from './components/card-modal/CardDetailModal';
import { Sidebar } from './components/layout/Sidebar';
import { InitialSetupWizard } from './components/setup/InitialSetupWizard';
import { TagManagementView } from './components/tags/TagManagementView';
import { OnboardingTutorial } from './components/tutorial/OnboardingTutorial';
import { InlineTextInput } from './components/ui/InlineTextInput';
import { createId } from './domain/id';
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
    dispatch,
    selectBoard,
  } = useKanban();

  const [isAddingFirstWorkspace, setIsAddingFirstWorkspace] = useState(false);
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
    const mql = window.matchMedia('(max-width: 767px)');
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setIsNarrowViewport(event.matches);
    };
    setIsNarrowViewport(mql.matches);
    mql.addEventListener('change', handleMediaChange);
    return () => mql.removeEventListener('change', handleMediaChange);
  }, []);

  if (!isHydrated) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        로컬 저장소 데이터를 불러오는 중...
      </div>
    );
  }

  const firstWorkspace = data.workspaces[0];
  const isMobileDrawerOpen =
    isNarrowViewport && !sidebarCollapsed && !isTutorialOpen;

  return (
    <div className="flex h-full overflow-hidden bg-slate-50">
      <Sidebar />

      <main
        inert={isMobileDrawerOpen ? true : undefined}
        className="flex min-w-0 flex-1 flex-col overflow-hidden"
      >
        {activeView === 'tags' ? (
          <TagManagementView />
        ) : activeBoard ? (
          <BoardView board={activeBoard} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm font-medium text-slate-500">
              {firstWorkspace
                ? '선택된 보드가 없습니다. 새 보드를 추가해 시작하세요.'
                : '등록된 워크스페이스가 없습니다. 새 워크스페이스를 추가해 시작하세요.'}
            </p>
            {firstWorkspace ? (
              <button
                type="button"
                onClick={() => {
                  const id = createId('bd');
                  dispatch({
                    type: 'ADD_BOARD',
                    id,
                    workspaceId: firstWorkspace.id,
                    name: '새 칸반 보드',
                  });
                  selectBoard(id);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>새 보드 추가</span>
              </button>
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
    <KanbanProvider>
      <KanbanWorkspaceShell />
    </KanbanProvider>
  );
}
