// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  __setIndexedDbWriteFailureForTests,
  saveKanbanSnapshot,
} from '../infrastructure/indexedDbRepository';
import {
  createTabSyncController,
  type TabSyncEventType,
} from '../infrastructure/tabSync';
import { kanbanReducer } from '../state/kanbanReducer';
import { validateAndParseBackupJson, createBackupEnvelope } from './backupSchema';
import { createSampleKanbanData } from './seed';
import { reconcileRemoteWithLocalChanges } from './snapshotMerge';

describe('snapshotMerge & multi-tab / IndexedDB persistence resilience', () => {
  afterEach(() => {
    __setIndexedDbWriteFailureForTests(false);
  });

  it('preserves concurrent non-conflicting card edits across two tabs without overwriting either tab', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const cardA = base.cards[0]!;
    const cardB = base.cards[1]!;

    // Tab A updates cardA's title
    const remoteFromTabA = kanbanReducer(base, {
      type: 'UPDATE_CARD',
      cardId: cardA.id,
      patch: { title: '탭 A에서 수정한 제목' },
    });

    // Concurrently, Tab B updates cardB's markdown and adds a new card
    const localInTabB1 = kanbanReducer(base, {
      type: 'UPDATE_CARD',
      cardId: cardB.id,
      patch: { contentMarkdown: '탭 B 동시 작성 본문' },
    });
    const localInTabB2 = kanbanReducer(localInTabB1, {
      type: 'ADD_CARD_AT_TOP',
      id: 'cd_tab_b_new',
      boardId: cardB.boardId,
      lineId: cardB.lineId,
      title: '탭 B 신규 카드',
    });

    const { merged, hasLocalOverlay } = reconcileRemoteWithLocalChanges(
      base,
      localInTabB2,
      remoteFromTabA,
    );

    expect(hasLocalOverlay).toBe(true);
    expect(merged.cards.find((c) => c.id === cardA.id)?.title).toBe(
      '탭 A에서 수정한 제목',
    );
    expect(merged.cards.find((c) => c.id === cardB.id)?.contentMarkdown).toBe(
      '탭 B 동시 작성 본문',
    );
    expect(merged.cards.some((c) => c.id === 'cd_tab_b_new')).toBe(true);
    expect(
      validateAndParseBackupJson(JSON.stringify(createBackupEnvelope(merged)))
        .ok,
    ).toBe(true);
  });

  it('drops local child modifications when remote tab deleted the parent board so foreign keys stay valid', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const boardId = base.boards[0]!.id;
    const cardA = base.cards[0]!;

    const remoteDeletedBoard = kanbanReducer(base, {
      type: 'DELETE_BOARD',
      boardId,
    });
    const localEditedCard = kanbanReducer(base, {
      type: 'UPDATE_CARD',
      cardId: cardA.id,
      patch: { title: '삭제된 보드의 카드 수정' },
    });

    const { merged } = reconcileRemoteWithLocalChanges(
      base,
      localEditedCard,
      remoteDeletedBoard,
    );
    expect(merged.boards.length).toBe(0);
    expect(merged.cards.length).toBe(0);
    expect(
      validateAndParseBackupJson(JSON.stringify(createBackupEnvelope(merged)))
        .ok,
    ).toBe(true);
  });

  it('returns explicit error status when IndexedDB write fails with QuotaExceededError', async () => {
    __setIndexedDbWriteFailureForTests(true);
    const sample = createSampleKanbanData('2026-12-09T00:00:00Z');
    const result = await saveKanbanSnapshot(sample);

    expect(result.ok).toBe(false);
    expect(result.errorMessage).toContain('JSON 내보내기');
  });

  it('delivers typed tab sync events (FILE_SYNC_UNLINKED, SITE_RESET, DATA_SAVED) across sibling controllers', async () => {
    const receivedByB: TabSyncEventType[] = [];
    const tabA = createTabSyncController(() => undefined);
    const tabB = createTabSyncController((type) => {
      receivedByB.push(type);
    });

    try {
      tabA.notifyFileSyncUnlinked();
      tabA.notifySiteReset();
      tabA.notifyDataSaved();

      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(receivedByB).toEqual([
        'FILE_SYNC_UNLINKED',
        'SITE_RESET',
        'DATA_SAVED',
      ]);
    } finally {
      tabA.dispose();
      tabB.dispose();
    }
  });
});
