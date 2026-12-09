import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react';
import { createBackupEnvelope } from '../../domain/backupSchema';
import { getTodayLocalIso } from '../../domain/filterRules';
import {
  clearStoredFileHandle,
  loadKanbanSnapshot,
  loadQuarantineSnapshot,
  saveKanbanSnapshot,
} from '../../infrastructure/indexedDbRepository';
import { createInitialKanbanData } from '../../domain/seed';
import { resetInitialSetupCompletion } from '../../domain/initialSetup';
import { resetTutorialCompletion } from '../../domain/tutorialSteps';
import { createTabSyncController } from '../../infrastructure/tabSync';

interface AppErrorBoundaryProps {
  readonly children: ReactNode;
}

interface AppErrorBoundaryState {
  readonly hasError: boolean;
  readonly errorMessage: string | null;
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  public state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  public static getDerivedStateFromError(err: unknown): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        err instanceof Error ? err.message : '예기치 못한 화면 오류가 발생했습니다.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[AppErrorBoundary]', error, info);
  }

  private handleExportRawSnapshot = async (): Promise<void> => {
    try {
      const [snapshot, quarantined] = await Promise.all([
        loadKanbanSnapshot(),
        loadQuarantineSnapshot(),
      ]);
      const payload = quarantined
        ? { exportedAt: new Date().toISOString(), quarantined, current: snapshot }
        : snapshot
          ? createBackupEnvelope(snapshot)
          : { exportedAt: new Date().toISOString(), raw: null };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `bisue-kanban-recovery-${getTodayLocalIso()}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore secondary export error
    }
  };

  private handleResetAndReload = async (): Promise<void> => {
    const sync = createTabSyncController(() => undefined);
    try {
      sync.notifyFileSyncUnlinked();
      await clearStoredFileHandle();
      resetTutorialCompletion();
      resetInitialSetupCompletion();
      localStorage.removeItem('bisue-kanban:v1:ui-prefs');
      const fresh = createInitialKanbanData();
      await saveKanbanSnapshot(fresh, { forceOverwrite: true });
      sync.notifySiteReset();
    } catch {
      // Ignore storage restriction
    } finally {
      sync.dispose();
    }
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 text-slate-900">
        <div
          role="alert"
          className="flex w-full max-w-md flex-col gap-4 rounded-2xl border border-red-200 bg-white p-6 shadow-xl"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
              <h1 className="text-base font-bold text-slate-900">
                화면을 불러오는 중 오류가 발생했습니다
              </h1>
              <p className="text-xs leading-relaxed text-slate-600">
                브라우저 로컬 저장소 데이터가 손상되었거나 예기치 못한 오류가 발생했습니다.
                먼저 현재 저장된 데이터를 JSON으로 백업한 뒤 저장소를 초기화해 복구할 수 있습니다.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => void this.handleExportRawSnapshot()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>복구용 JSON 다운로드</span>
            </button>
            <button
              type="button"
              onClick={() => void this.handleResetAndReload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>저장소 초기화 후 새로고침</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
