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
import { createInitialKanbanData } from './seed';
import {
  computeTagBadgePalette,
  getAvailableTagsForBoard,
  hasDuplicateTagNameInOverlappingScope,
} from './tagRules';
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

  it('produces readable dark foreground palette even for pure yellow or white HEX', () => {
    const yellowPalette = computeTagBadgePalette('#FFFF00');
    const whitePalette = computeTagBadgePalette('#FFFFFF');
    expect(yellowPalette.textColor).not.toBe('rgb(255, 255, 0)');
    expect(whitePalette.textColor).not.toBe('rgb(255, 255, 255)');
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
  it('creates boards with default 3 lines (할일, 진행중, 완료) and cascades tag deletion', () => {
    let state = createInitialKanbanData('2026-12-08T00:00:00Z');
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
    const valid = createInitialKanbanData('2026-12-08T00:00:00Z');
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
    let state = createInitialKanbanData('2026-12-08T00:00:00Z');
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
    let state = createInitialKanbanData('2026-12-08T00:00:00Z');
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

    // 2. Delete original line — archived card remains preserved in board archive
    state = kanbanReducer(state, {
      type: 'DELETE_LINE',
      lineId: originLine.id,
    });
    expect(state.cards.some((c) => c.id === targetCard.id)).toBe(true);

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
});
