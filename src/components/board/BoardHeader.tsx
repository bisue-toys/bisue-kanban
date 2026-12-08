import { useState, type ReactNode } from 'react';
import { Archive, PanelLeftOpen, Pencil } from 'lucide-react';
import type { Board, Workspace } from '../../domain/types';
import { useKanban } from '../../state/useKanban';
import { InlineTextInput } from '../ui/InlineTextInput';
import { SwitchToggle } from '../ui/SwitchToggle';

export interface BoardHeaderProps {
  readonly workspace: Workspace | undefined;
  readonly board: Board;
  readonly archivedCount: number;
  readonly onOpenArchive: () => void;
  readonly onRenameBoard: (nextName: string) => void;
  readonly onToggleCompactView: (compactView: boolean) => void;
  readonly filterSlot?: ReactNode;
}

export function BoardHeader({
  workspace,
  board,
  archivedCount,
  onOpenArchive,
  onRenameBoard,
  onToggleCompactView,
  filterSlot,
}: BoardHeaderProps) {
  const { sidebarCollapsed, toggleSidebarCollapsed } = useKanban();
  const [isRenaming, setIsRenaming] = useState(false);

  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 md:min-h-14.5 md:gap-3 md:px-6 md:py-2.5">
      <div className="flex min-w-0 items-center gap-2 text-sm">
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

        {workspace ? (
          <>
            <span className="hidden truncate font-medium text-slate-500 sm:inline">
              {workspace.name}
            </span>
            <span className="hidden text-slate-300 sm:inline">/</span>
          </>
        ) : null}

        {isRenaming ? (
          <div className="w-48 sm:w-56">
            <InlineTextInput
              initialValue={board.name}
              restoreInitialWhenEmpty
              onSave={(name) => {
                onRenameBoard(name);
                setIsRenaming(false);
              }}
              onCancel={() => setIsRenaming(false)}
            />
          </div>
        ) : (
          <>
            <h1
              data-view-heading="true"
              tabIndex={-1}
              className="truncate text-base font-bold tracking-tight text-slate-900 outline-none"
            >
              {board.name}
            </h1>
            <button
              type="button"
              onClick={() => setIsRenaming(true)}
              className="ml-0.5 inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.75 text-[11px] font-semibold text-slate-600 shadow-2xs transition-colors hover:bg-slate-50"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">이름 수정</span>
            </button>
          </>
        )}
      </div>

      <div
        data-tour="board-toolbar"
        className="flex flex-wrap items-center gap-2"
      >
        {filterSlot}
        <button
          type="button"
          onClick={onOpenArchive}
          aria-label={
            archivedCount > 0
              ? `보관함 (보관된 카드 ${archivedCount}개)`
              : '보관함'
          }
          className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg border px-2.5 text-xs shadow-2xs transition-colors sm:px-2.75 ${
            archivedCount > 0
              ? 'border-indigo-200 bg-indigo-50/70 font-semibold text-indigo-800 hover:bg-indigo-100/80'
              : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Archive
            className="h-3.5 w-3.5 shrink-0 opacity-80"
            aria-hidden="true"
          />
          <span>보관함</span>
          {archivedCount > 0 ? (
            <span className="rounded-full bg-indigo-600 px-1.5 py-0.25 text-[10.5px] font-bold text-white">
              {archivedCount}
            </span>
          ) : null}
        </button>
        <SwitchToggle
          label="간략화 보기"
          checked={board.compactView}
          onChange={onToggleCompactView}
        />
      </div>
    </header>
  );
}
