import { useState, type ReactNode } from 'react';
import { Archive, Pencil } from 'lucide-react';
import type { Board, Workspace } from '../../domain/types';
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
  const [isRenaming, setIsRenaming] = useState(false);

  return (
    <header className="flex min-h-14.5 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-2.5">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        {workspace ? (
          <>
            <span className="truncate font-medium text-slate-500">
              {workspace.name}
            </span>
            <span className="text-slate-300">/</span>
          </>
        ) : null}

        {isRenaming ? (
          <div className="w-56">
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
              className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.75 text-[11px] font-semibold text-slate-600 shadow-2xs transition-colors hover:bg-slate-50"
            >
              <Pencil className="h-3 w-3" />
              <span>이름 수정</span>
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
          className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg border px-2.75 text-xs shadow-2xs transition-colors ${
            archivedCount > 0
              ? 'border-indigo-200 bg-indigo-50/70 font-semibold text-indigo-800 hover:bg-indigo-100/80'
              : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Archive className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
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
