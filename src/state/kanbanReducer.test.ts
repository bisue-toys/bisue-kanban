import { describe, expect, it } from 'vitest';
import { salvageKanbanSnapshotFromStorage } from '../domain/backupSchema';
import { isPristineInitialWorkspace } from '../domain/initialSetup';
import {
  sanitizeImportedMarkdown,
  stripBase64ImagesFromMarkdown,
} from '../domain/markdownPolicy';
import { createInitialKanbanData, createSampleKanbanData } from '../domain/seed';
import { kanbanReducer } from './kanbanReducer';

describe('kanbanReducer, salvageKanbanSnapshotFromStorage & markdown edge cases', () => {
  it('filters unknown and out-of-scope tagIds in UPDATE_CARD so persisted snapshots never carry dangling foreign keys', () => {
    let state = createSampleKanbanData('2026-12-09T00:00:00Z');
    state = kanbanReducer(state, {
      type: 'ADD_WORKSPACE',
      id: 'ws_other',
      initialBoardId: 'bd_other',
      name: '다른 워크스페이스',
    });
    state = kanbanReducer(state, {
      type: 'ADD_TAG',
      id: 'tg_other_ws',
      name: '외부전용',
      color: '#2563EB',
      scope: { type: 'workspace', workspaceId: 'ws_other' },
    });

    const targetCard = state.cards[0]!;
    const validGlobalTag = state.tags.find((t) => t.scope.type === 'global')!;

    const updated = kanbanReducer(state, {
      type: 'UPDATE_CARD',
      cardId: targetCard.id,
      patch: {
        tagIds: [validGlobalTag.id, 'tg_deleted_ghost', 'tg_other_ws', validGlobalTag.id],
      },
    });

    const cardAfter = updated.cards.find((c) => c.id === targetCard.id)!;
    expect(cardAfter.tagIds).toEqual([validGlobalTag.id]);
  });

  it('salvages snapshots with dangling tagIds or inverted schedules without wiping user boards/cards, and flags non-object payloads as corrupted', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const drifted = {
      ...base,
      cards: base.cards.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              tagIds: [...c.tagIds, 'tg_stale_deleted'],
              targetSchedule: {
                mode: 'range',
                startDate: '2026-12-25',
                endDate: '2026-12-10',
              },
            }
          : c,
      ),
    };

    const salvaged = salvageKanbanSnapshotFromStorage(drifted);
    expect(salvaged.status).toBe('salvaged');
    if (salvaged.status === 'salvaged') {
      expect(salvaged.data.cards.length).toBe(base.cards.length);
      expect(salvaged.data.cards[0]!.tagIds).not.toContain('tg_stale_deleted');
      expect(salvaged.data.cards[0]!.targetSchedule).toEqual({
        mode: 'range',
        startDate: '2026-12-10',
        endDate: '2026-12-25',
      });
    }

    expect(salvageKanbanSnapshotFromStorage({ schemaVersion: 999 }).status).toBe(
      'corrupted',
    );
  });

  it('supports DUPLICATE_CARD, ARCHIVE_CARD -> DELETE_LINE -> RESTORE_ARCHIVED_CARD fallback to first line, and APPLY_INITIAL_SETUP', () => {
    let state = createSampleKanbanData('2026-12-09T00:00:00Z');
    const boardId = state.boards[0]!.id;
    const doneLine = state.lines.find((l) => l.boardId === boardId && l.order === 2)!;
    const doneCard = state.cards.find((c) => c.lineId === doneLine.id)!;

    // Duplicate card right below source card
    state = kanbanReducer(state, {
      type: 'DUPLICATE_CARD',
      cardId: doneCard.id,
      newCardId: 'cd_dup_1',
    });
    const dupCard = state.cards.find((c) => c.id === 'cd_dup_1');
    expect(dupCard?.title).toContain('(복사본)');
    expect(dupCard?.lineId).toBe(doneLine.id);

    // Archive original card, delete its parent line, then restore -> lands in first surviving line
    state = kanbanReducer(state, { type: 'ARCHIVE_CARD', cardId: doneCard.id });
    state = kanbanReducer(state, { type: 'DELETE_LINE', lineId: doneLine.id });
    const archivedCard = state.cards.find((c) => c.id === doneCard.id)!;
    expect(archivedCard.archivedFromLineTitle).toBe('완료');

    state = kanbanReducer(state, {
      type: 'RESTORE_ARCHIVED_CARD',
      cardId: doneCard.id,
    });
    const restored = state.cards.find((c) => c.id === doneCard.id)!;
    const firstSurvivingLine = state.lines
      .filter((l) => l.boardId === boardId)
      .sort((a, b) => a.order - b.order)[0]!;
    expect(restored.archivedAt).toBeNull();
    expect(restored.lineId).toBe(firstSurvivingLine.id);

    // APPLY_INITIAL_SETUP populates customized workspace, board, lines, tags, and starter cards
    const pristine = createInitialKanbanData('2026-12-09T00:00:00Z');
    expect(isPristineInitialWorkspace(pristine)).toBe(true);
    const renamed = kanbanReducer(pristine, {
      type: 'RENAME_BOARD',
      boardId: pristine.boards[0]!.id,
      name: '커스텀 보드명',
    });
    expect(isPristineInitialWorkspace(renamed)).toBe(false);

    const configured = kanbanReducer(pristine, {
      type: 'APPLY_INITIAL_SETUP',
      payload: {
        createdBoardId: pristine.boards[0]!.id,
        workspaceName: '제품 개발팀',
        boardName: 'Q4 로드맵',
        lineTitles: ['백로그', '진행', '검수', '완료'],
        tags: [
          { key: 'k1', name: '긴급', color: '#EF4444', scopeType: 'global' },
        ],
        starterCards: [{ key: 'sc1', title: '킥오프 미팅', tagKeys: ['k1'] }],
      },
    });
    expect(configured.workspaces[0]!.name).toBe('제품 개발팀');
    expect(configured.boards[0]!.name).toBe('Q4 로드맵');
    expect(configured.lines.length).toBe(4);
    expect(configured.tags.length).toBe(1);
    expect(configured.cards[0]!.tagIds.length).toBe(1);
  });

  it('strips srcset Base64 payloads and multiline/nested javascript: markdown links on import', () => {
    const dirty = [
      '<img src="https://example.com/a.png" srcset="data:image/png;base64,AAAA 2x" />',
      '[멀티라인\n링크](javascript:alert(1))',
      '[![배지](https://example.com/b.png)](javascript:alert(2))',
    ].join('\n');

    expect(stripBase64ImagesFromMarkdown(dirty)).not.toContain('data:image');
    const sanitized = sanitizeImportedMarkdown(dirty);
    expect(sanitized).not.toContain('data:image');
    expect(sanitized).not.toContain('javascript:');
  });
});
