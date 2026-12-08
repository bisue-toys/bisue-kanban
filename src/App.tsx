import { Kanban } from 'lucide-react';
import { KanbanProvider } from './state/KanbanContext';
import { useKanban } from './state/useKanban';

function KanbanWorkspaceShell() {
  const { data, isHydrated, activeBoard } = useKanban();

  if (!isHydrated) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        로컬 저장소 데이터를 불러오는 중...
      </div>
    );
  }

  return (
    <div className="flex h-full items-center justify-center bg-slate-50 p-6">
      <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
          <Kanban className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold tracking-tight text-slate-900">
          Kanban Workspace
        </h1>
        <p className="text-sm text-slate-600">
          IndexedDB 저장소 연결 완료 — 워크스페이스 {data.workspaces.length}개 · 활성 보드:{' '}
          <span className="font-semibold text-indigo-600">
            {activeBoard?.name ?? '없음'}
          </span>
        </p>
      </div>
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
