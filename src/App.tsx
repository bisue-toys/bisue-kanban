import { Plus } from 'lucide-react';
import { Sidebar } from './components/layout/Sidebar';
import { createId } from './domain/id';
import { KanbanProvider } from './state/KanbanContext';
import { useKanban } from './state/useKanban';

function KanbanWorkspaceShell() {
  const {
    data,
    isHydrated,
    activeView,
    activeBoard,
    dispatch,
    selectBoard,
  } = useKanban();

  if (!isHydrated) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        로컬 저장소 데이터를 불러오는 중...
      </div>
    );
  }

  const firstWorkspace = data.workspaces[0];

  return (
    <div className="flex h-full overflow-hidden bg-slate-50">
      <Sidebar />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {activeView === 'tags' ? (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
            태그 관리 화면을 준비 중입니다.
          </div>
        ) : activeBoard ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            <header className="flex h-14.5 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium text-slate-500">
                  {
                    data.workspaces.find(
                      (ws) => ws.id === activeBoard.workspaceId,
                    )?.name
                  }
                </span>
                <span className="text-slate-300">/</span>
                <span className="text-base font-bold tracking-tight text-slate-900">
                  {activeBoard.name}
                </span>
              </div>
            </header>
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
              선택된 보드: <strong className="mx-1 text-slate-800">{activeBoard.name}</strong> (라인 및 카드 캔버스 연결 예정)
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm font-medium text-slate-500">
              {firstWorkspace
                ? '선택된 보드가 없습니다. 새 보드를 추가해 시작하세요.'
                : '좌측 사이드바에서 새 워크스페이스를 먼저 추가해 주세요.'}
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
                <Plus className="h-4 w-4" />
                <span>새 보드 추가</span>
              </button>
            ) : null}
          </div>
        )}
      </main>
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
