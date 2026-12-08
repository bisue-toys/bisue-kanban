import { useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import type { Board, Workspace } from '../../domain/types';
import { InlineTextInput } from '../ui/InlineTextInput';
import { SwitchToggle } from '../ui/SwitchToggle';

export interface BoardHeaderProps {
  readonly workspace: Workspace | undefined;
  readonly board: Board;
  readonly onRenameBoard: (nextName: string) => void;
  readonly onToggleCompactView: (compactView: boolean) => void;
  readonly filterSlot?: ReactNode;
}

export function BoardHeader({
  workspace,
  board,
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
        <SwitchToggle
          label="간략화 보기"
          checked={board.compactView}
          onChange={onToggleCompactView}
        />
      </div>
    </header>
  );
}
