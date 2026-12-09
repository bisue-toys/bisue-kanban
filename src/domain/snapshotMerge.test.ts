// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  __resetIndexedDbRepositoryForTests,
  __setIndexedDbWriteFailureForTests,
  loadKanbanSnapshot,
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
  beforeEach(async () => {
    await __resetIndexedDbRepositoryForTests();
  });

  afterEach(async () => {
    await __resetIndexedDbRepositoryForTests();
  });

  it('atomically merges concurrent two-tab IndexedDB writes even when Tab A writes with a stale base before BroadcastChannel arrives', async () => {
    const s0 = createSampleKanbanData('2026-12-09T00:00:00Z');
    const boardId = s0.boards[0]!.id;
    const lineId = s0.lines[0]!.id;

    // Both Tab A and Tab B hydrate from S0
    const initRes = await saveKanbanSnapshot(s0, { forceOverwrite: true });
    expect(initRes.ok).toBe(true);

    // Tab B creates Card B and commits S_B1 to IndexedDB
    const sB1 = kanbanReducer(s0, {
      type: 'ADD_CARD_AT_TOP',
      id: 'cd_from_tab_b',
      boardId,
      lineId,
      title: '탭 B에서 생성한 카드',
    });
    const resB = await saveKanbanSnapshot(sB1, { baseSnapshot: s0 });
    expect(resB.ok).toBe(true);

    // Milliseconds later (before Tab B's broadcast arrives), Tab A still has baseSnapshot = S0 and creates Card A
    const sA1 = kanbanReducer(s0, {
      type: 'ADD_CARD_AT_TOP',
      id: 'cd_from_tab_a',
      boardId,
      lineId,
      title: '탭 A에서 동시 생성한 카드',
    });
    const resA = await saveKanbanSnapshot(sA1, { baseSnapshot: s0 });
    expect(resA.ok).toBe(true);
    if (resA.ok) {
      expect(resA.mergedWithDisk).toBe(true);
    }

    // Real IndexedDB record MUST preserve BOTH Tab B's card and Tab A's card
    const diskFinal = await loadKanbanSnapshot();
    expect(diskFinal).not.toBeNull();
    expect(diskFinal?.cards.some((c) => c.id === 'cd_from_tab_b')).toBe(true);
    expect(diskFinal?.cards.some((c) => c.id === 'cd_from_tab_a')).toBe(true);
    expect(
      validateAndParseBackupJson(
        JSON.stringify(createBackupEnvelope(diskFinal!)),
      ).ok,
    ).toBe(true);
  });

  it('deduplicates concurrently created overlapping-scope tags and remaps card tagIds so exported JSON stays valid', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const card0 = base.cards[0]!;
    const card1 = base.cards[1]!;

    // Tab A creates global tag "배포대기" (tg_dup_a) and attaches it to card0
    let remoteTabA = kanbanReducer(base, {
      type: 'ADD_TAG',
      id: 'tg_dup_a',
      name: '배포대기',
      color: '#2563EB',
      scope: { type: 'global' },
    });
    remoteTabA = kanbanReducer(remoteTabA, {
      type: 'UPDATE_CARD',
      cardId: card0.id,
      patch: { tagIds: [...card0.tagIds, 'tg_dup_a'] },
    });

    // Tab B concurrently creates overlapping workspace tag "배포대기" (tg_dup_b) and attaches it to card1
    let localTabB = kanbanReducer(base, {
      type: 'ADD_TAG',
      id: 'tg_dup_b',
      name: '배포대기',
      color: '#16A34A',
      scope: { type: 'workspace', workspaceId: base.workspaces[0]!.id },
    });
    localTabB = kanbanReducer(localTabB, {
      type: 'UPDATE_CARD',
      cardId: card1.id,
      patch: { tagIds: [...card1.tagIds, 'tg_dup_b'] },
    });

    const { merged } = reconcileRemoteWithLocalChanges(
      base,
      localTabB,
      remoteTabA,
    );
    const matchingTags = merged.tags.filter((t) => t.name === '배포대기');
    expect(matchingTags).toHaveLength(1);
    const canonicalId = matchingTags[0]!.id;
    expect(
      merged.cards.find((c) => c.id === card0.id)?.tagIds,
    ).toContain(canonicalId);
    expect(
      merged.cards.find((c) => c.id === card1.id)?.tagIds,
    ).toContain(canonicalId);
    expect(
      validateAndParseBackupJson(JSON.stringify(createBackupEnvelope(merged)))
        .ok,
    ).toBe(true);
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

  it('delivers typed tab sync events (FILE_SYNC_LINKED, FILE_SYNC_UNLINKED, SITE_RESET, DATA_SAVED) across sibling controllers', async () => {
    const receivedByB: TabSyncEventType[] = [];
    const tabA = createTabSyncController(() => undefined);
    const tabB = createTabSyncController((type) => {
      receivedByB.push(type);
    });

    try {
      tabA.notifyFileSyncLinked();
      tabA.notifyFileSyncUnlinked();
      tabA.notifySiteReset();
      tabA.notifyDataSaved();

      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(receivedByB).toEqual([
        'FILE_SYNC_LINKED',
        'FILE_SYNC_UNLINKED',
        'SITE_RESET',
        'DATA_SAVED',
      ]);
    } finally {
      tabA.dispose();
      tabB.dispose();
    }
  });

  it('preserves sibling-tab committed cards when back-to-back local writes queue during an in-flight IndexedDB merge', async () => {
    const s0 = createSampleKanbanData('2026-12-09T00:00:00Z');
    const boardId = s0.boards[0]!.id;
    const lineId = s0.lines[0]!.id;

    await saveKanbanSnapshot(s0, { forceOverwrite: true });

    // Sibling Tab B commits Card B to IndexedDB before Tab A receives any broadcast
    const diskWithTabB = kanbanReducer(s0, {
      type: 'ADD_CARD_AT_TOP',
      id: 'cd_from_tab_b',
      boardId,
      lineId,
      title: '탭 B 선저장 카드',
    });
    await saveKanbanSnapshot(diskWithTabB, { baseSnapshot: s0 });

    // Tab A rapidly dispatches two sequential edits (S1 then S2) both still holding `baseSnapshot: s0`
    const tabAS1 = kanbanReducer(s0, {
      type: 'ADD_CARD_AT_TOP',
      id: 'cd_tab_a_edit_1',
      boardId,
      lineId,
      title: '탭 A 연속 편집 1',
    });
    const tabAS2 = kanbanReducer(tabAS1, {
      type: 'ADD_CARD_AT_TOP',
      id: 'cd_tab_a_edit_2',
      boardId,
      lineId,
      title: '탭 A 연속 편집 2',
    });

    const p1 = saveKanbanSnapshot(tabAS1, { baseSnapshot: s0 });
    const p2 = saveKanbanSnapshot(tabAS2, { baseSnapshot: s0 });
    const [, finalRes] = await Promise.all([p1, p2]);

    expect(finalRes.ok).toBe(true);
    if (finalRes.ok) {
      expect(finalRes.mergedWithDisk).toBe(true);
    }

    const diskAfter = await loadKanbanSnapshot();
    const cardIds = new Set(diskAfter?.cards.map((c) => c.id) ?? []);
    expect(cardIds.has('cd_from_tab_b')).toBe(true);
    expect(cardIds.has('cd_tab_a_edit_1')).toBe(true);
    expect(cardIds.has('cd_tab_a_edit_2')).toBe(true);
  });

  it('preserves sibling-tab card edits and deletions in the SAME column when local ADD_CARD_AT_TOP shifts all sibling card orders', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const boardId = base.boards[0]!.id;
    const todoLine = base.lines.find((l) => l.boardId === boardId && l.order === 0)!;
    const card1 = base.cards.find((c) => c.lineId === todoLine.id)!;

    // 1. Tab A edits Card 1's markdown & title; Tab B adds a new card at the top of the SAME `todoLine` (shifting Card 1's order 0 -> 1)
    const remoteEditedCard1 = kanbanReducer(base, {
      type: 'UPDATE_CARD',
      cardId: card1.id,
      patch: {
        title: '탭 A에서 수정한 제목',
        contentMarkdown: '탭 A 상세 마크다운 본문',
      },
    });
    const localAddedAtTopSameLine = kanbanReducer(base, {
      type: 'ADD_CARD_AT_TOP',
      id: 'cd_new_top_same_line',
      boardId,
      lineId: todoLine.id,
      title: '같은 라인 최상단 신규 카드',
    });

    const { merged: mergedEdit } = reconcileRemoteWithLocalChanges(
      base,
      localAddedAtTopSameLine,
      remoteEditedCard1,
    );
    const mergedCard1 = mergedEdit.cards.find((c) => c.id === card1.id);
    const mergedTop = mergedEdit.cards.find((c) => c.id === 'cd_new_top_same_line');
    expect(mergedCard1?.title).toBe('탭 A에서 수정한 제목');
    expect(mergedCard1?.contentMarkdown).toBe('탭 A 상세 마크다운 본문');
    expect(mergedTop?.order).toBe(0);
    expect(mergedCard1?.order).toBe(1);

    // 2. Tab A deletes Card 1; Tab B adds a new card at the top of the SAME `todoLine` -> Card 1 MUST NOT resurrect
    const remoteDeletedCard1 = kanbanReducer(base, {
      type: 'DELETE_CARD',
      cardId: card1.id,
    });
    const { merged: mergedDelete } = reconcileRemoteWithLocalChanges(
      base,
      localAddedAtTopSameLine,
      remoteDeletedCard1,
    );
    expect(mergedDelete.cards.some((c) => c.id === card1.id)).toBe(false);
    expect(
      mergedDelete.cards.some((c) => c.id === 'cd_new_top_same_line'),
    ).toBe(true);

    // 3. Field-level 3-way Card merge: Tab A edits Card 1 markdown while Tab B clears Card 1 tagIds
    const localClearedTags = kanbanReducer(base, {
      type: 'UPDATE_CARD',
      cardId: card1.id,
      patch: { tagIds: [] },
    });
    const { merged: mergedFields } = reconcileRemoteWithLocalChanges(
      base,
      localClearedTags,
      remoteEditedCard1,
    );
    const cardAfterFieldMerge = mergedFields.cards.find((c) => c.id === card1.id);
    expect(cardAfterFieldMerge?.contentMarkdown).toBe('탭 A 상세 마크다운 본문');
    expect(cardAfterFieldMerge?.tagIds).toEqual([]);
  });
});
