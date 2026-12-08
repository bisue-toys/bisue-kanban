import { Kanban } from 'lucide-react';

export function App() {
  return (
    <div className="flex h-full items-center justify-center bg-slate-50 p-6">
      <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
          <Kanban className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold tracking-tight text-slate-900">
          Kanban Workspace
        </h1>
        <p className="text-sm text-slate-500">
          로컬 브라우저 저장 기반 칸반 보드 초기 배포 파이프라인이 활성화되었습니다.
        </p>
      </div>
    </div>
  );
}
