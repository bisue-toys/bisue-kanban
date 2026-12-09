import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Tag as TagIcon,
  X,
} from 'lucide-react';
import { isBoardFilterActive } from '../../domain/filterRules';
import { getAvailableTagsForBoard } from '../../domain/tagRules';
import type {
  Board,
  ScheduleFilterMode,
  TagMatchMode,
} from '../../domain/types';
import { useKanban } from '../../state/useKanban';
import { TagBadge } from '../ui/TagBadge';

const SCHEDULE_OPTIONS: readonly {
  readonly value: ScheduleFilterMode;
  readonly label: string;
}[] = [
  { value: 'all', label: '전체' },
  { value: 'overdue', label: '기한 지남' },
  { value: 'today', label: '오늘' },
  { value: 'this_week', label: '이번 주' },
  { value: 'custom_range', label: '특정 기간' },
  { value: 'unscheduled', label: '일정 없음' },
];

export interface BoardFilterBarProps {
  readonly board: Board;
}

export function BoardFilterBar({ board }: BoardFilterBarProps) {
  const { data, boardFilter, updateBoardFilter, resetBoardFilter } =
    useKanban();

  const [openDropdown, setOpenDropdown] = useState<'schedule' | 'tags' | null>(
    null,
  );
  const [mobileFiltersExpanded, setMobileFiltersExpanded] = useState(false);

  const containerRef = useRef<HTMLElement | null>(null);
  const scheduleBoxRef = useRef<HTMLDivElement | null>(null);
  const scheduleTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tagsBoxRef = useRef<HTMLDivElement | null>(null);
  const tagsTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!openDropdown) return;
    const handleOutside = (e: PointerEvent | MouseEvent) => {
      const activeBox =
        openDropdown === 'schedule'
          ? scheduleBoxRef.current
          : tagsBoxRef.current;
      if (activeBox && !activeBox.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
    };
  }, [openDropdown]);

  // Only dismiss on blur when keyboard focus explicitly moves to another element outside the popover.
  // When `e.relatedTarget` is `null` (native `<input type="date">` browser calendar picker, scrollbar drag,
  // or clicking non-focusable padding inside the popover), keep the popover open; outside clicks are handled above.
  const handleScheduleBlur = (e: ReactFocusEvent<HTMLDivElement>) => {
    if (
      openDropdown === 'schedule' &&
      e.relatedTarget !== null &&
      !e.currentTarget.contains(e.relatedTarget as Node)
    ) {
      setOpenDropdown(null);
    }
  };

  const handleTagsBlur = (e: ReactFocusEvent<HTMLDivElement>) => {
    if (
      openDropdown === 'tags' &&
      e.relatedTarget !== null &&
      !e.currentTarget.contains(e.relatedTarget as Node)
    ) {
      setOpenDropdown(null);
    }
  };

  const handleDropdownKeyDown = (
    kind: 'schedule' | 'tags',
    e: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    if (openDropdown === kind && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpenDropdown(null);
      if (kind === 'schedule') {
        scheduleTriggerRef.current?.focus();
      } else {
        tagsTriggerRef.current?.focus();
      }
    }
  };

  const availableTags = useMemo(
    () => getAvailableTagsForBoard(data.tags, board.workspaceId, board.id),
    [data.tags, board.workspaceId, board.id],
  );

  const selectedTags = useMemo(() => {
    const selectedSet = new Set(boardFilter.selectedTagIds);
    return availableTags.filter((t) => selectedSet.has(t.id));
  }, [availableTags, boardFilter.selectedTagIds]);

  const currentScheduleLabel = useMemo(() => {
    if (boardFilter.scheduleMode === 'custom_range') {
      const start = boardFilter.customRangeStart
        ? boardFilter.customRangeStart.replace(/-/g, '.')
        : '';
      const end = boardFilter.customRangeEnd
        ? boardFilter.customRangeEnd.replace(/-/g, '.')
        : '';
      if (start && end) return `${start} ~ ${end}`;
      if (start) return `${start} ~`;
      if (end) return `~ ${end}`;
      return '특정 기간';
    }
    return (
      SCHEDULE_OPTIONS.find((opt) => opt.value === boardFilter.scheduleMode)
        ?.label ?? '전체'
    );
  }, [
    boardFilter.scheduleMode,
    boardFilter.customRangeStart,
    boardFilter.customRangeEnd,
  ]);

  const tagSummaryText = useMemo(() => {
    if (selectedTags.length === 0) return '태그: 전체';
    const names =
      selectedTags.length <= 2
        ? selectedTags.map((t) => t.name).join(', ')
        : `${selectedTags[0]?.name ?? ''} 외 ${selectedTags.length - 1}개`;
    return `태그: ${names} (${boardFilter.tagMatchMode})`;
  }, [selectedTags, boardFilter.tagMatchMode]);

  const toggleTagSelection = (tagId: string) => {
    const exists = boardFilter.selectedTagIds.includes(tagId);
    const nextIds = exists
      ? boardFilter.selectedTagIds.filter((id) => id !== tagId)
      : [...boardFilter.selectedTagIds, tagId];
    updateBoardFilter({ selectedTagIds: nextIds });
  };

  const setTagMatchMode = (mode: TagMatchMode) => {
    updateBoardFilter({ tagMatchMode: mode });
  };

  const filterActive = isBoardFilterActive(boardFilter);
  const hasSearch = boardFilter.searchQuery.trim().length > 0;
  const hasScheduleFilter = boardFilter.scheduleMode !== 'all';
  const hasTagFilter = selectedTags.length > 0;
  const activePopoverFilterCount =
    (hasScheduleFilter ? 1 : 0) + (hasTagFilter ? 1 : 0);

  return (
    <search
      ref={containerRef}
      aria-label="보드 카드 필터"
      className="flex flex-wrap items-center gap-2"
    >
      {/* 1. Search Input */}
      <div
        className={`flex h-8.5 items-center gap-1.5 rounded-lg border px-2.5 shadow-2xs transition-colors sm:px-2.75 ${
          hasSearch
            ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
            : 'border-slate-200 bg-white text-slate-600 focus-within:border-indigo-400'
        }`}
      >
        <Search
          className="h-3.5 w-3.5 shrink-0 opacity-70"
          aria-hidden="true"
        />
        <input
          type="search"
          value={boardFilter.searchQuery}
          onChange={(e) => updateBoardFilter({ searchQuery: e.target.value })}
          placeholder="제목 / 내용 검색..."
          aria-label="카드 제목 또는 내용 검색"
          className="w-28 bg-transparent text-xs font-medium text-slate-900 transition-[width] duration-200 ease-out placeholder:text-slate-400 focus:w-36 focus:outline-none sm:w-36 sm:focus:w-48"
        />
        {hasSearch ? (
          <button
            type="button"
            onClick={() => updateBoardFilter({ searchQuery: '' })}
            aria-label="검색어 지우기"
            className="-mr-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded text-indigo-600 hover:bg-indigo-100"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Compact Mobile Filter Disclosure Toggle (< 640px) */}
      <button
        type="button"
        aria-expanded={mobileFiltersExpanded}
        onClick={() => setMobileFiltersExpanded((prev) => !prev)}
        className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg border px-2.5 text-xs shadow-2xs transition-colors sm:hidden ${
          activePopoverFilterCount > 0 || mobileFiltersExpanded
            ? 'border-indigo-300 bg-indigo-50 font-semibold text-indigo-800'
            : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50'
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>필터</span>
        {activePopoverFilterCount > 0 ? (
          <span className="rounded-full bg-indigo-600 px-1.5 py-0.25 text-[10px] font-bold text-white">
            {activePopoverFilterCount}
          </span>
        ) : null}
      </button>

      <div
        className={`${
          mobileFiltersExpanded ? 'flex flex-wrap items-center gap-2' : 'hidden'
        } sm:contents`}
      >
        {/* 2. Target Schedule Filter */}
        <div
          ref={scheduleBoxRef}
          onBlur={handleScheduleBlur}
          onKeyDown={(e) => handleDropdownKeyDown('schedule', e)}
          className="relative"
        >
          <button
            ref={scheduleTriggerRef}
            type="button"
            aria-expanded={openDropdown === 'schedule'}
            onClick={() =>
              setOpenDropdown((prev) =>
                prev === 'schedule' ? null : 'schedule',
              )
            }
            className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg border px-2.75 text-xs shadow-2xs transition-colors ${
              hasScheduleFilter
                ? 'border-indigo-300 bg-indigo-50 font-semibold text-indigo-800'
                : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Calendar
              className="h-3.5 w-3.5 shrink-0 opacity-75"
              aria-hidden="true"
            />
            <span>목표 일정: {currentScheduleLabel}</span>
            <ChevronDown
              className="h-3.25 w-3.25 shrink-0 opacity-70"
              aria-hidden="true"
            />
          </button>

          {openDropdown === 'schedule' ? (
            <div className="kb-popover-left absolute top-10 left-0 z-40 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-2 shadow-xl sm:right-0 sm:left-auto sm:origin-top-right">
              <div className="mb-1 px-2 py-1 text-[11px] font-bold text-slate-500">
                목표 일정 필터
              </div>
              <div className="flex flex-col gap-0.5">
                {SCHEDULE_OPTIONS.map((opt) => {
                  const selected = boardFilter.scheduleMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        updateBoardFilter({ scheduleMode: opt.value });
                        if (opt.value !== 'custom_range') {
                          setOpenDropdown(null);
                        }
                      }}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                        selected
                          ? 'bg-indigo-50 font-semibold text-indigo-700'
                          : 'font-medium text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {selected ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {boardFilter.scheduleMode === 'custom_range' ? (
                <div className="mt-2 flex flex-col gap-1.5 border-t border-slate-100 px-2 pt-2.5 pb-1">
                  <span className="text-[11px] font-semibold text-slate-500">
                    조회 기간 선택
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      max="9999-12-31"
                      aria-label="조회 시작일"
                      value={boardFilter.customRangeStart}
                      onChange={(e) =>
                        updateBoardFilter({ customRangeStart: e.target.value })
                      }
                      className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 focus:border-indigo-400 focus:outline-none"
                    />
                    <span className="text-xs text-slate-500">~</span>
                    <input
                      type="date"
                      max="9999-12-31"
                      aria-label="조회 종료일"
                      value={boardFilter.customRangeEnd}
                      onChange={(e) =>
                        updateBoardFilter({ customRangeEnd: e.target.value })
                      }
                      className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 focus:border-indigo-400 focus:outline-none"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 3. Multi-Tag Filter (with OR / AND condition inside popover) */}
        <div
          ref={tagsBoxRef}
          onBlur={handleTagsBlur}
          onKeyDown={(e) => handleDropdownKeyDown('tags', e)}
          className="relative"
        >
          <button
            ref={tagsTriggerRef}
            type="button"
            aria-expanded={openDropdown === 'tags'}
            onClick={() =>
              setOpenDropdown((prev) => (prev === 'tags' ? null : 'tags'))
            }
            className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg border px-2.75 text-xs shadow-2xs transition-colors ${
              hasTagFilter
                ? 'border-indigo-300 bg-indigo-50 font-semibold text-indigo-800'
                : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50'
            }`}
          >
            <TagIcon
              className="h-3.5 w-3.5 shrink-0 opacity-75"
              aria-hidden="true"
            />
            <span className="max-w-44 truncate">{tagSummaryText}</span>
            <ChevronDown
              className="h-3.25 w-3.25 shrink-0 opacity-70"
              aria-hidden="true"
            />
          </button>

          {openDropdown === 'tags' ? (
            <div className="kb-popover-left absolute top-10 left-0 z-40 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-xl sm:right-0 sm:left-auto sm:origin-top-right">
              <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-900">
                  태그 다중 선택
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10.5px] font-semibold text-slate-500">
                    조건
                  </span>
                  <div
                    role="group"
                    aria-label="태그 필터 결합 조건"
                    className="inline-flex rounded-md bg-slate-200/80 p-0.5 text-[10.5px] font-bold"
                  >
                    <button
                      type="button"
                      aria-pressed={boardFilter.tagMatchMode === 'OR'}
                      onClick={() => setTagMatchMode('OR')}
                      className={`min-h-6 rounded px-2 py-0.5 transition-colors ${
                        boardFilter.tagMatchMode === 'OR'
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      OR
                    </button>
                    <button
                      type="button"
                      aria-pressed={boardFilter.tagMatchMode === 'AND'}
                      onClick={() => setTagMatchMode('AND')}
                      className={`min-h-6 rounded px-2 py-0.5 transition-colors ${
                        boardFilter.tagMatchMode === 'AND'
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      AND
                    </button>
                  </div>
                </div>
              </div>

              {availableTags.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  사용 가능한 태그가 없습니다.
                </p>
              ) : (
                <div className="flex max-h-60 flex-col gap-1 overflow-y-auto pr-0.5">
                  {availableTags.map((tag) => {
                    const checked = boardFilter.selectedTagIds.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleTagSelection(tag.id)}
                        className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-left transition-colors ${
                          checked ? 'bg-slate-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {checked ? (
                            <CheckSquare
                              className="h-3.5 w-3.5 shrink-0 text-indigo-600"
                              aria-hidden="true"
                            />
                          ) : (
                            <Square
                              className="h-3.5 w-3.5 shrink-0 text-slate-500"
                              aria-hidden="true"
                            />
                          )}
                          <TagBadge tag={tag} />
                        </span>
                        {checked ? (
                          <span className="text-[10.5px] font-medium text-slate-500">
                            선택됨
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}

              {hasTagFilter ? (
                <div className="mt-2 border-t border-slate-100 pt-2 text-right">
                  <button
                    type="button"
                    onClick={() => updateBoardFilter({ selectedTagIds: [] })}
                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    태그 선택 모두 해제
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 4. Reset All Filters */}
        {filterActive ? (
          <button
            type="button"
            onClick={resetBoardFilter}
            className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11.5px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>초기화</span>
          </button>
        ) : null}
      </div>
    </search>
  );
}
