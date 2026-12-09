import { describe, expect, it } from 'vitest';
import {
  createBackupEnvelope,
  validateAndParseBackupJson,
} from './backupSchema';
import {
  DEFAULT_BOARD_FILTER,
  filterCardsForBoard,
  formatScheduleDisplay,
  stripMarkdownToPlainText,
} from './filterRules';
import {
  createInitialKanbanData,
  createSampleKanbanData,
  createTutorialPreviewKanbanData,
} from './seed';
import {
  hasCompletedInitialSetup,
  isPristineInitialWorkspace,
  markInitialSetupCompleted,
  requiresResetBeforeManualInitialSetup,
  resetInitialSetupCompletion,
  shouldAutoOpenInitialSetup,
} from './initialSetup';
import {
  hasCompletedTutorial,
  markTutorialCompleted,
} from './tutorialSteps';
import {
  computeTagBadgePalette,
  getAvailableTagsForBoard,
  getWcagContrastRatioFromLuminance,
  hasDuplicateTagNameInOverlappingScope,
  PRESET_TAG_COLORS,
} from './tagRules';
import { applyCardDragOverTarget, sortByOrder } from './orderRules';
import type { BoardFilterState, Card, Tag } from './types';
import { kanbanReducer } from '../state/kanbanReducer';

describe('tagRules', () => {
  const tags: Tag[] = [
    {
      id: 't_global',
      name: '긴급',
      color: '#EF4444',
      scope: { type: 'global' },
      createdAt: '2026-12-08T00:00:00Z',
    },
    {
      id: 't_ws1',
      name: '기획',
      color: '#2563EB',
      scope: { type: 'workspace', workspaceId: 'ws_1' },
      createdAt: '2026-12-08T00:00:00Z',
    },
    {
      id: 't_ws2',
      name: '인사',
      color: '#16A34A',
      scope: { type: 'workspace', workspaceId: 'ws_2' },
      createdAt: '2026-12-08T00:00:00Z',
    },
    {
      id: 't_bd1',
      name: '프론트',
      color: '#EA580C',
      scope: { type: 'board', workspaceId: 'ws_1', boardId: 'bd_1' },
      createdAt: '2026-12-08T00:00:00Z',
    },
    {
      id: 't_bd2',
      name: 'QA전용',
      color: '#7C3AED',
      scope: { type: 'board', workspaceId: 'ws_1', boardId: 'bd_2' },
      createdAt: '2026-12-08T00:00:00Z',
    },
  ];

  it('merges global + matching workspace + matching board tags seamlessly', () => {
    const available = getAvailableTagsForBoard(tags, 'ws_1', 'bd_1');
    expect(available.map((t) => t.id)).toEqual(['t_global', 't_ws1', 't_bd1']);
  });

  it('blocks duplicate names across overlapping scopes and allows disjoint scopes', () => {
    // Global overlaps with everything
    expect(
      hasDuplicateTagNameInOverlappingScope(tags, '긴급', {
        type: 'board',
        workspaceId: 'ws_2',
        boardId: 'bd_9',
      }),
    ).toBe(true);

    // Board inside ws_1 overlaps with ws_1 tag '기획'
    expect(
      hasDuplicateTagNameInOverlappingScope(tags, ' 기획 ', {
        type: 'board',
        workspaceId: 'ws_1',
        boardId: 'bd_2',
      }),
    ).toBe(true);

    // Sibling boards bd_1 and bd_2 do NOT overlap for board-scoped tags
    expect(
      hasDuplicateTagNameInOverlappingScope(tags, '프론트', {
        type: 'board',
        workspaceId: 'ws_1',
        boardId: 'bd_2',
      }),
    ).toBe(false);

    // Different workspaces ws_1 and ws_2 do NOT overlap
    expect(
      hasDuplicateTagNameInOverlappingScope(tags, '기획', {
        type: 'workspace',
        workspaceId: 'ws_2',
      }),
    ).toBe(false);
  });

  it('guarantees WCAG AA (>= 4.5:1) contrast ratio across bright, mid-luminance, dark, and preset HEX colors', () => {
    const parseRgbLuminance = (rgbStr: string): number => {
      const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(rgbStr);
      expect(m).not.toBeNull();
      const toLin = (c: number) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return (
        0.2126 * toLin(Number(m![1])) +
        0.7152 * toLin(Number(m![2])) +
        0.0722 * toLin(Number(m![3]))
      );
    };

    const samples = [
      ...PRESET_TAG_COLORS,
      '#FFFFFF',
      '#FFFF00',
      '#00FF00',
      '#00B545',
      '#38BDF8',
      '#9CA3AF',
      '#8E95A2',
      '#D4D4D4',
      '#000000',
    ];

    for (const hex of samples) {
      const palette = computeTagBadgePalette(hex);
      const ratio = getWcagContrastRatioFromLuminance(
        parseRgbLuminance(palette.backgroundColor),
        parseRgbLuminance(palette.textColor),
      );
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('filterRules', () => {
  const sampleCards: Card[] = [
    {
      id: 'c1',
      boardId: 'bd1',
      lineId: 'l1',
      title: '고객사 요구사항 정의',
      contentMarkdown: '### 세부 스펙\n- **POC** 검증 및 [문서](https://example.com)',
      tagIds: ['t1', 't2'],
      checklistGroups: [],
      targetSchedule: {
        mode: 'range',
        startDate: '2026-12-07',
        endDate: '2026-12-10',
      },
      order: 0,
      createdAt: '2026-12-08T00:00:00Z',
    },
    {
      id: 'c2',
      boardId: 'bd1',
      lineId: 'l1',
      title: '기한 지난 레거시 점검',
      contentMarkdown: '',
      tagIds: ['t1'],
      checklistGroups: [],
      targetSchedule: {
        mode: 'range',
        startDate: '2026-12-01',
        endDate: '2026-12-05',
      },
      order: 1,
      createdAt: '2026-12-08T00:00:00Z',
    },
    {
      id: 'c3',
      boardId: 'bd1',
      lineId: 'l2',
      title: '일정 없는 백로그',
      contentMarkdown: '추후 논의',
      tagIds: [],
      checklistGroups: [],
      targetSchedule: null,
      order: 0,
      createdAt: '2026-12-08T00:00:00Z',
    },
  ];

  it('formats single and range schedules without extra suffixes', () => {
    expect(
      formatScheduleDisplay({ mode: 'single', date: '2026-12-16' }),
    ).toBe('2026.12.16');
    expect(
      formatScheduleDisplay({
        mode: 'range',
        startDate: '2026-12-14',
        endDate: '2026-12-10',
      }),
    ).toBe('2026.12.10 ~ 2026.12.14');
  });

  it('strips markdown syntax when searching plain text', () => {
    expect(
      stripMarkdownToPlainText('### 제목\n**강조** 및 [링크텍스트](https://secret-url.test)'),
    ).toBe('제목 강조 및 링크텍스트');

    const byUrl: BoardFilterState = {
      ...DEFAULT_BOARD_FILTER,
      searchQuery: 'example.com',
    };
    expect(
      filterCardsForBoard(sampleCards, byUrl, '2026-12-08').map((c) => c.id),
    ).toEqual([]);

    const byPlainWord: BoardFilterState = {
      ...DEFAULT_BOARD_FILTER,
      searchQuery: 'POC 검증',
    };
    expect(
      filterCardsForBoard(sampleCards, byPlainWord, '2026-12-08').map((c) => c.id),
    ).toEqual(['c1']);

    // Preserves snake_case / underscore tokens (`VITE_BASE_PATH`, `user_profile_id`) in prose & code spans
    const envPlain = stripMarkdownToPlainText(
      '배포 시 `VITE_BASE_PATH` 환경변수와 user_profile_id 및 _기울임_ 확인',
    );
    expect(envPlain).toContain('VITE_BASE_PATH');
    expect(envPlain).toContain('user_profile_id');
    expect(envPlain).toContain('기울임');
  });

  it('evaluates multi-tag OR vs AND and schedule modes accurately', () => {
    const orFilter: BoardFilterState = {
      ...DEFAULT_BOARD_FILTER,
      selectedTagIds: ['t1', 't2'],
      tagMatchMode: 'OR',
    };
    expect(
      filterCardsForBoard(sampleCards, orFilter, '2026-12-08').map((c) => c.id),
    ).toEqual(['c1', 'c2']);

    const andFilter: BoardFilterState = {
      ...DEFAULT_BOARD_FILTER,
      selectedTagIds: ['t1', 't2'],
      tagMatchMode: 'AND',
    };
    expect(
      filterCardsForBoard(sampleCards, andFilter, '2026-12-08').map((c) => c.id),
    ).toEqual(['c1']);

    const overdueFilter: BoardFilterState = {
      ...DEFAULT_BOARD_FILTER,
      scheduleMode: 'overdue',
    };
    expect(
      filterCardsForBoard(sampleCards, overdueFilter, '2026-12-08').map(
        (c) => c.id,
      ),
    ).toEqual(['c2']);

    // Temp exempt newly created card stays visible even under active filter
    expect(
      filterCardsForBoard(
        sampleCards,
        overdueFilter,
        '2026-12-08',
        new Set(['c3']),
      ).map((c) => c.id),
    ).toEqual(['c2', 'c3']);
  });
});

describe('kanbanReducer & backupSchema', () => {
  it('seeds clean initial state with 0 dummy tags and 0 dummy cards, while providing ephemeral tutorial preview', () => {
    const clean = createInitialKanbanData('2026-12-08T00:00:00Z');
    expect(clean.workspaces).toHaveLength(1);
    expect(clean.boards).toHaveLength(1);
    expect(clean.lines.map((l) => l.title)).toEqual(['할일', '진행중', '완료']);
    expect(clean.tags).toEqual([]);
    expect(clean.cards).toEqual([]);

    const preview = createTutorialPreviewKanbanData(clean, '2026-12-08T00:00:00Z');
    expect(preview.cards.length).toBeGreaterThan(0);
    expect(preview.tags.length).toBeGreaterThan(0);
    // Original clean snapshot remains completely unpolluted
    expect(clean.cards).toEqual([]);
    expect(clean.tags).toEqual([]);
  });

  it('applies user-chosen initial setup cleanly on a pristine initial workspace', () => {
    let state = createInitialKanbanData('2026-12-08T00:00:00Z');
    const originalBoardId = state.boards[0]!.id;
    expect(isPristineInitialWorkspace(state)).toBe(true);

    state = kanbanReducer(state, {
      type: 'APPLY_INITIAL_SETUP',
      payload: {
        workspaceName: '제품 개발팀',
        boardName: '2026 Q4 스프린트',
        lineTitles: ['백로그', '진행중', '검수', '완료'],
        tags: [
          {
            key: 'k_urgent',
            name: '긴급',
            color: '#EF4444',
            scopeType: 'global',
          },
          {
            key: 'k_fe',
            name: '프론트엔드',
            color: '#2563EB',
            scopeType: 'board',
          },
        ],
        starterCards: [
          {
            key: 'sc_1',
            title: '초기 아키텍처 세팅',
            tagKeys: ['k_urgent', 'k_fe'],
          },
        ],
      },
    });

    expect(state.workspaces).toHaveLength(1);
    expect(state.workspaces[0]?.name).toBe('제품 개발팀');
    expect(state.boards).toHaveLength(1);
    expect(state.boards[0]?.id).toBe(originalBoardId);
    expect(state.boards[0]?.name).toBe('2026 Q4 스프린트');
    expect(
      state.lines
        .filter((l) => l.boardId === originalBoardId)
        .sort((a, b) => a.order - b.order)
        .map((l) => l.title),
    ).toEqual(['백로그', '진행중', '검수', '완료']);
    expect(state.tags.map((t) => t.name)).toEqual(['긴급', '프론트엔드']);
    expect(state.cards).toHaveLength(1);
    expect(state.cards[0]?.title).toBe('초기 아키텍처 세팅');
    expect(state.cards[0]?.tagIds).toHaveLength(2);
    expect(isPristineInitialWorkspace(state)).toBe(false);
  });

  it('persists and resets initial setup completion flag safely', () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };

    expect(hasCompletedInitialSetup(storage)).toBe(false);
    markInitialSetupCompleted(storage);
    expect(hasCompletedInitialSetup(storage)).toBe(true);
    resetInitialSetupCompletion(storage);
    expect(hasCompletedInitialSetup(storage)).toBe(false);

    // Skipping/completing tutorial marks ONLY tutorial completed, keeping initial setup independent
    markTutorialCompleted(storage);
    expect(hasCompletedTutorial(storage)).toBe(true);
    expect(hasCompletedInitialSetup(storage)).toBe(false);
    expect(
      shouldAutoOpenInitialSetup({
        initialSetupCompleted: hasCompletedInitialSetup(storage),
        isPristineWorkspace: true,
      }),
    ).toBe(true);
    expect(
      requiresResetBeforeManualInitialSetup({
        initialSetupCompleted: false,
        isPristineWorkspace: true,
      }),
    ).toBe(false);
    expect(
      requiresResetBeforeManualInitialSetup({
        initialSetupCompleted: true,
        isPristineWorkspace: true,
      }),
    ).toBe(true);
    expect(
      requiresResetBeforeManualInitialSetup({
        initialSetupCompleted: false,
        isPristineWorkspace: false,
      }),
    ).toBe(true);
  });

  it('creates boards with default 3 lines (할일, 진행중, 완료) and cascades tag deletion', () => {
    let state = createSampleKanbanData('2026-12-08T00:00:00Z');
    const wsId = state.workspaces[0]!.id;

    state = kanbanReducer(state, {
      type: 'ADD_BOARD',
      id: 'bd_new',
      workspaceId: wsId,
      name: '신규 보드',
    });

    const newBoardLines = state.lines
      .filter((l) => l.boardId === 'bd_new')
      .sort((a, b) => a.order - b.order);
    expect(newBoardLines.map((l) => l.title)).toEqual(['할일', '진행중', '완료']);

    const targetTagId = state.tags[0]!.id;
    expect(state.cards.some((c) => c.tagIds.includes(targetTagId))).toBe(true);

    state = kanbanReducer(state, { type: 'DELETE_TAG', tagId: targetTagId });
    expect(state.tags.some((t) => t.id === targetTagId)).toBe(false);
    expect(state.cards.some((c) => c.tagIds.includes(targetTagId))).toBe(false);
  });

  it('round-trips valid backup JSON and rejects corrupted foreign keys', () => {
    const valid = createSampleKanbanData('2026-12-08T00:00:00Z');
    const envelope = createBackupEnvelope(valid, '2026-12-08T01:00:00Z');
    const parsed = validateAndParseBackupJson(JSON.stringify(envelope));
    expect(parsed.ok).toBe(true);

    const broken = {
      ...valid,
      lines: [
        ...valid.lines,
        { id: 'ln_orphan', boardId: 'bd_nonexistent', title: '고아 라인', order: 0 },
      ],
    };
    const brokenResult = validateAndParseBackupJson(JSON.stringify(broken));
    expect(brokenResult.ok).toBe(false);
  });

  it('duplicates a card right below the source with cloned checklist IDs and properties', () => {
    let state = createSampleKanbanData('2026-12-08T00:00:00Z');
    const source = state.cards.find((c) => c.checklistGroups.length > 0)!;
    expect(source).toBeDefined();

    state = kanbanReducer(state, {
      type: 'DUPLICATE_CARD',
      cardId: source.id,
      newCardId: 'cd_dup_test',
    });

    const dup = state.cards.find((c) => c.id === 'cd_dup_test')!;
    expect(dup).toBeDefined();
    expect(dup.title).toBe(`${source.title} (복사본)`);
    expect(dup.lineId).toBe(source.lineId);
    expect(dup.contentMarkdown).toBe(source.contentMarkdown);
    expect(dup.tagIds).toEqual(source.tagIds);
    expect(dup.targetSchedule).toEqual(source.targetSchedule);
    expect(dup.checklistGroups.length).toBe(source.checklistGroups.length);
    expect(dup.checklistGroups[0]!.id).not.toBe(source.checklistGroups[0]!.id);
    expect(dup.checklistGroups[0]!.items.map((i) => i.text)).toEqual(
      source.checklistGroups[0]!.items.map((i) => i.text),
    );

    const lineCards = state.cards
      .filter((c) => c.lineId === source.lineId && !c.archivedAt)
      .sort((a, b) => a.order - b.order);
    const srcIdx = lineCards.findIndex((c) => c.id === source.id);
    expect(lineCards[srcIdx + 1]?.id).toBe('cd_dup_test');
  });

  it('archives single cards and entire lines, preserves archive on line deletion, restores, and round-trips JSON', () => {
    let state = createSampleKanbanData('2026-12-08T00:00:00Z');
    const targetCard = state.cards[0]!;
    const originLine = state.lines.find((l) => l.id === targetCard.lineId)!;

    // 1. Single card archive
    state = kanbanReducer(state, {
      type: 'ARCHIVE_CARD',
      cardId: targetCard.id,
    });
    const archivedCard = state.cards.find((c) => c.id === targetCard.id)!;
    expect(Boolean(archivedCard.archivedAt)).toBe(true);
    expect(archivedCard.archivedFromLineTitle).toBe(originLine.title);

    // 2. Delete original line — archived card remains preserved with its deleted lineId so Archive UI knows original line was deleted
    state = kanbanReducer(state, {
      type: 'DELETE_LINE',
      lineId: originLine.id,
    });
    const afterLineDelete = state.cards.find((c) => c.id === targetCard.id)!;
    expect(afterLineDelete).toBeDefined();
    expect(afterLineDelete.lineId).toBe(originLine.id);
    expect(afterLineDelete.archivedFromLineTitle).toBe(originLine.title);

    // 3. Round-trip backup JSON with archived card
    const envelope = createBackupEnvelope(state, '2026-12-09T00:00:00Z');
    const parsed = validateAndParseBackupJson(JSON.stringify(envelope));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const roundTripped = parsed.data.cards.find((c) => c.id === targetCard.id)!;
      expect(Boolean(roundTripped.archivedAt)).toBe(true);
      expect(roundTripped.archivedFromLineTitle).toBe(originLine.title);
    }

    // 4. Restore archived card -> falls back to remaining first line on board
    state = kanbanReducer(state, {
      type: 'RESTORE_ARCHIVED_CARD',
      cardId: targetCard.id,
    });
    const restored = state.cards.find((c) => c.id === targetCard.id)!;
    expect(restored.archivedAt).toBeNull();
    expect(state.lines.some((l) => l.id === restored.lineId)).toBe(true);

    // 5. Archive all cards in a line & clear board archive
    state = kanbanReducer(state, {
      type: 'ARCHIVE_CARDS_IN_LINE',
      lineId: restored.lineId,
    });
    expect(
      state.cards.some((c) => c.lineId === restored.lineId && !c.archivedAt),
    ).toBe(false);

    state = kanbanReducer(state, {
      type: 'CLEAR_ARCHIVED_CARDS',
      boardId: restored.boardId,
    });
    expect(state.cards.some((c) => Boolean(c.archivedAt))).toBe(false);
  });

  it('places cross-line dragged cards at exact top index 0 without +1 double-shift and ignores own-column header hover', () => {
    const cards: Card[] = [
      {
        id: 'c_a',
        boardId: 'bd1',
        lineId: 'l1',
        title: 'A',
        contentMarkdown: '',
        tagIds: [],
        checklistGroups: [],
        targetSchedule: null,
        order: 0,
        createdAt: '2026-12-08T00:00:00Z',
      },
      {
        id: 'c_top',
        boardId: 'bd1',
        lineId: 'l2',
        title: 'B',
        contentMarkdown: '',
        tagIds: [],
        checklistGroups: [],
        targetSchedule: null,
        order: 0,
        createdAt: '2026-12-08T00:00:00Z',
      },
      {
        id: 'c_bottom',
        boardId: 'bd1',
        lineId: 'l2',
        title: 'C',
        contentMarkdown: '',
        tagIds: [],
        checklistGroups: [],
        targetSchedule: null,
        order: 1,
        createdAt: '2026-12-08T00:00:00Z',
      },
    ];

    // Hovering own column header (`line:l2`) for top card `c_top` must NOT teleport `c_top` below `c_bottom`
    const afterOwnHeader = applyCardDragOverTarget(cards, 'c_top', {
      kind: 'line',
      entityId: 'l2',
    });
    expect(
      sortByOrder(afterOwnHeader.filter((c) => c.lineId === 'l2')).map(
        (c) => c.id,
      ),
    ).toEqual(['c_top', 'c_bottom']);

    // Cross-line drag of `c_a` onto `c_top` places `c_a` at index 0 (`[c_a, c_top, c_bottom]`)
    const afterCrossLine = applyCardDragOverTarget(cards, 'c_a', {
      kind: 'card',
      entityId: 'c_top',
    });
    expect(
      sortByOrder(afterCrossLine.filter((c) => c.lineId === 'l2')).map(
        (c) => c.id,
      ),
    ).toEqual(['c_a', 'c_top', 'c_bottom']);

    // Cross-line drag onto a 1-card column below the sole card (`insertAfter: true`) places `c_a` AFTER `c_top`
    const oneCardTarget = cards.filter((c) => c.id !== 'c_bottom');
    const afterSingleBottomCard = applyCardDragOverTarget(
      oneCardTarget,
      'c_a',
      {
        kind: 'card',
        entityId: 'c_top',
        insertAfter: true,
      },
    );
    expect(
      sortByOrder(afterSingleBottomCard.filter((c) => c.lineId === 'l2')).map(
        (c) => c.id,
      ),
    ).toEqual(['c_top', 'c_a']);

    // Even after preview already moved `c_a` above `c_top` (`[c_a, c_top]`), dragging into `line:l2` bottom zone (`insertAfter: true`) moves `c_a` to bottom
    const previewAtTop = applyCardDragOverTarget(oneCardTarget, 'c_a', {
      kind: 'card',
      entityId: 'c_top',
      insertAfter: false,
    });
    const movedToColumnBottom = applyCardDragOverTarget(previewAtTop, 'c_a', {
      kind: 'line',
      entityId: 'l2',
      insertAfter: true,
    });
    expect(
      sortByOrder(movedToColumnBottom.filter((c) => c.lineId === 'l2')).map(
        (c) => c.id,
      ),
    ).toEqual(['c_top', 'c_a']);
  });

  it('assigns monotonic non-colliding order indices when adding workspaces or boards after deletions', () => {
    let state = createSampleKanbanData('2026-12-08T00:00:00Z');
    const wsId = state.workspaces[0]!.id;
    const firstBoardId = state.boards[0]!.id;

    state = kanbanReducer(state, {
      type: 'ADD_BOARD',
      id: 'bd_b',
      workspaceId: wsId,
      name: '보드 B',
    });
    state = kanbanReducer(state, {
      type: 'ADD_BOARD',
      id: 'bd_c',
      workspaceId: wsId,
      name: '보드 C',
    });

    // Delete the first two boards, then add Board D — Board D must sort AFTER surviving Board C
    state = kanbanReducer(state, { type: 'DELETE_BOARD', boardId: firstBoardId });
    state = kanbanReducer(state, { type: 'DELETE_BOARD', boardId: 'bd_b' });
    state = kanbanReducer(state, {
      type: 'ADD_BOARD',
      id: 'bd_d',
      workspaceId: wsId,
      name: '보드 D',
    });

    const orderedBoardIds = sortByOrder(
      state.boards.filter((b) => b.workspaceId === wsId),
    ).map((b) => b.id);
    expect(orderedBoardIds).toEqual(['bd_c', 'bd_d']);
    expect(new Set(state.boards.map((b) => b.order)).size).toBe(2);
  });

  it('ignores malformed 5-digit ISO years in UPDATE_CARD targetSchedule so state stays export-valid', () => {
    const initial = createSampleKanbanData('2026-12-08T00:00:00Z');
    const card = initial.cards[0]!;
    const prevSchedule = card.targetSchedule;

    const afterInvalid = kanbanReducer(initial, {
      type: 'UPDATE_CARD',
      cardId: card.id,
      patch: {
        targetSchedule: { mode: 'single', date: '02026-12-09' },
      },
    });
    expect(
      afterInvalid.cards.find((c) => c.id === card.id)?.targetSchedule,
    ).toEqual(prevSchedule);
  });
});
