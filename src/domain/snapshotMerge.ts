import {
  hasDuplicateTagNameInOverlappingScope,
  isTagApplicableToBoard,
} from './tagRules';
import type { Board, Card, KanbanData, Line, Tag } from './types';

function entityChanged<T>(a: T | undefined, b: T | undefined): boolean {
  if (a === b) return false;
  if (!a || !b) return true;
  return JSON.stringify(a) !== JSON.stringify(b);
}

function stripOrderField<T>(item: T): unknown {
  if (item && typeof item === 'object' && 'order' in item) {
    const clone = { ...(item as Record<string, unknown>) };
    delete clone.order;
    return clone;
  }
  return item;
}

function substantiveEntityChanged<T>(
  a: T | undefined,
  b: T | undefined,
): boolean {
  if (a === b) return false;
  if (!a || !b) return true;
  return JSON.stringify(stripOrderField(a)) !== JSON.stringify(stripOrderField(b));
}

function getOptionalOrder(item: unknown): number | undefined {
  if (
    item &&
    typeof item === 'object' &&
    'order' in item &&
    typeof (item as { order?: unknown }).order === 'number'
  ) {
    return (item as { order: number }).order;
  }
  return undefined;
}

function withUpdatedOrder<T>(item: T, nextOrder: number): T {
  if (item && typeof item === 'object' && 'order' in item) {
    return { ...(item as Record<string, unknown>), order: nextOrder } as T;
  }
  return item;
}

function mergeCardFieldsThreeWay(
  baseCard: Card,
  localCard: Card,
  remoteCard: Card,
): Card {
  const pickField = <K extends keyof Card>(key: K): Card[K] =>
    entityChanged(baseCard[key], localCard[key])
      ? localCard[key]
      : remoteCard[key];

  const localLineMoved = baseCard.lineId !== localCard.lineId;
  const localOrderChanged = baseCard.order !== localCard.order;
  const remoteOrderChanged = baseCard.order !== remoteCard.order;

  const mergedOrder =
    localLineMoved || (localOrderChanged && !remoteOrderChanged)
      ? localCard.order
      : localOrderChanged
        ? localCard.order
        : remoteCard.order;

  return {
    id: localCard.id,
    boardId: pickField('boardId'),
    lineId: pickField('lineId'),
    title: pickField('title'),
    contentMarkdown: pickField('contentMarkdown'),
    tagIds: pickField('tagIds'),
    checklistGroups: pickField('checklistGroups'),
    targetSchedule: pickField('targetSchedule'),
    order: mergedOrder,
    createdAt: remoteCard.createdAt,
    ...(pickField('archivedAt') !== undefined
      ? { archivedAt: pickField('archivedAt') }
      : {}),
    ...(pickField('archivedFromLineTitle') !== undefined
      ? { archivedFromLineTitle: pickField('archivedFromLineTitle') }
      : {}),
  };
}

function normalizeSequentialOrder<T extends { readonly order: number }>(
  items: readonly T[],
): T[] {
  return [...items]
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => a.item.order - b.item.order || a.idx - b.idx)
    .map(({ item }, normalizedIdx) => ({ ...item, order: normalizedIdx }));
}

function mergeCollectionById<T extends { readonly id: string }>(
  baseItems: readonly T[],
  localItems: readonly T[],
  remoteItems: readonly T[],
  mergeThreeWay?: (baseItem: T, localItem: T, remoteItem: T) => T,
): { readonly items: T[]; readonly localDiffApplied: boolean } {
  const baseMap = new Map(baseItems.map((item) => [item.id, item]));
  const localMap = new Map(localItems.map((item) => [item.id, item]));
  const mergedMap = new Map(remoteItems.map((item) => [item.id, item]));

  let localDiffApplied = false;

  // 1. Propagate local deletions of entities that existed in base
  for (const baseId of baseMap.keys()) {
    if (!localMap.has(baseId) && mergedMap.has(baseId)) {
      mergedMap.delete(baseId);
      localDiffApplied = true;
    }
  }

  // 2. Propagate local additions and field-level / order-level modifications
  for (const [id, localItem] of localMap.entries()) {
    const baseItem = baseMap.get(id);
    const remoteExisting = mergedMap.get(id);

    if (!baseItem) {
      // Newly created locally
      if (!remoteExisting || entityChanged(remoteExisting, localItem)) {
        mergedMap.set(id, localItem);
        localDiffApplied = true;
      }
      continue;
    }

    if (!remoteExisting) {
      // Deleted by a sibling tab — never resurrect a remotely deleted entity
      // (especially when `.order` merely shifted due to a top-insertion in the same column)
      continue;
    }

    const localSubstChanged = substantiveEntityChanged(baseItem, localItem);
    const baseOrder = getOptionalOrder(baseItem);
    const localOrder = getOptionalOrder(localItem);
    const remoteOrder = getOptionalOrder(remoteExisting);
    const localOrdChanged = baseOrder !== localOrder;
    const remoteOrdChanged = baseOrder !== remoteOrder;

    if (!localSubstChanged && !localOrdChanged) {
      continue;
    }

    if (!localSubstChanged && localOrdChanged) {
      // Pure `.order` shift locally (e.g., `ADD_CARD_AT_TOP` shifted all cards below it):
      // preserve 100% of `remoteExisting`'s substantive content edits while adopting the shifted local order
      if (localOrder !== undefined && !remoteOrdChanged && remoteOrder !== localOrder) {
        mergedMap.set(id, withUpdatedOrder(remoteExisting, localOrder));
        localDiffApplied = true;
      }
      continue;
    }

    // Substantive local edit occurred
    const nextMerged = mergeThreeWay
      ? mergeThreeWay(baseItem, localItem, remoteExisting)
      : !localOrdChanged && remoteOrdChanged && remoteOrder !== undefined
        ? withUpdatedOrder(localItem, remoteOrder)
        : localItem;

    if (entityChanged(remoteExisting, nextMerged)) {
      mergedMap.set(id, nextMerged);
      localDiffApplied = true;
    }
  }

  return {
    items: Array.from(mergedMap.values()),
    localDiffApplied,
  };
}

function findOverlappingCanonicalTag(
  acceptedTags: readonly Tag[],
  candidate: Tag,
): Tag | undefined {
  const lower = candidate.name.trim().toLowerCase();
  return acceptedTags.find(
    (existing) =>
      existing.name.trim().toLowerCase() === lower &&
      hasDuplicateTagNameInOverlappingScope(
        [existing],
        candidate.name,
        candidate.scope,
      ),
  );
}

/**
 * Reconciles an incoming sibling-tab `remote` snapshot with any concurrent
 * unsaved local edits relative to `base` (the last persisted snapshot).
 * Enforces all foreign-key, tag-uniqueness, and sequential-order invariants
 * so the resulting `KanbanData` is always 100% valid for JSON backup/restore.
 */
export function reconcileRemoteWithLocalChanges(
  base: KanbanData | null,
  local: KanbanData,
  remote: KanbanData,
): { readonly merged: KanbanData; readonly hasLocalOverlay: boolean } {
  if (!base || local === base) {
    return { merged: remote, hasLocalOverlay: false };
  }

  const wsMerged = mergeCollectionById(
    base.workspaces,
    local.workspaces,
    remote.workspaces,
  );
  const normalizedWorkspaces = normalizeSequentialOrder(wsMerged.items);
  const validWsIds = new Set(normalizedWorkspaces.map((ws) => ws.id));

  const bdMerged = mergeCollectionById(
    base.boards,
    local.boards,
    remote.boards,
  );
  const filteredBoards = bdMerged.items.filter((b) =>
    validWsIds.has(b.workspaceId),
  );
  const normalizedBoards: Board[] = [];
  for (const ws of normalizedWorkspaces) {
    normalizedBoards.push(
      ...normalizeSequentialOrder(
        filteredBoards.filter((b) => b.workspaceId === ws.id),
      ),
    );
  }
  const validBoardById = new Map(normalizedBoards.map((b) => [b.id, b]));

  const lnMerged = mergeCollectionById(base.lines, local.lines, remote.lines);
  const filteredLines = lnMerged.items.filter((l) =>
    validBoardById.has(l.boardId),
  );
  const normalizedLines: Line[] = [];
  for (const bd of normalizedBoards) {
    normalizedLines.push(
      ...normalizeSequentialOrder(
        filteredLines.filter((l) => l.boardId === bd.id),
      ),
    );
  }
  const validLineById = new Map(normalizedLines.map((l) => [l.id, l]));

  const tgMerged = mergeCollectionById(base.tags, local.tags, remote.tags);
  const scopeValidTags = tgMerged.items.filter((t) => {
    if (t.scope.type === 'global') return true;
    if (t.scope.type === 'workspace') {
      return validWsIds.has(t.scope.workspaceId);
    }
    const bd = validBoardById.get(t.scope.boardId);
    return Boolean(bd && bd.workspaceId === t.scope.workspaceId);
  });

  // Deduplicate tags created concurrently with identical names in overlapping scopes
  const dedupedTags: Tag[] = [];
  const remappedTagIds = new Map<string, string>();
  for (const candidate of scopeValidTags) {
    if (
      hasDuplicateTagNameInOverlappingScope(
        dedupedTags,
        candidate.name,
        candidate.scope,
      )
    ) {
      const canonical = findOverlappingCanonicalTag(dedupedTags, candidate);
      if (canonical) {
        remappedTagIds.set(candidate.id, canonical.id);
      }
      continue;
    }
    dedupedTags.push(candidate);
  }
  const tagById = new Map(dedupedTags.map((t) => [t.id, t]));

  const cdMerged = mergeCollectionById(
    base.cards,
    local.cards,
    remote.cards,
    mergeCardFieldsThreeWay,
  );
  const validCards = cdMerged.items
    .filter((c) => {
      if (!validBoardById.has(c.boardId)) return false;
      const line = validLineById.get(c.lineId);
      if (c.archivedAt) {
        return !line || line.boardId === c.boardId;
      }
      return Boolean(line && line.boardId === c.boardId);
    })
    .map((c) => {
      const board = validBoardById.get(c.boardId)!;
      const seen = new Set<string>();
      const cleanedTagIds: string[] = [];
      for (const rawTid of c.tagIds) {
        const resolvedTid = remappedTagIds.get(rawTid) ?? rawTid;
        const tag = tagById.get(resolvedTid);
        if (
          tag &&
          !seen.has(resolvedTid) &&
          isTagApplicableToBoard(tag, board.workspaceId, board.id)
        ) {
          seen.add(resolvedTid);
          cleanedTagIds.push(resolvedTid);
        }
      }
      return cleanedTagIds.length === c.tagIds.length &&
        cleanedTagIds.every((id, i) => id === c.tagIds[i])
        ? c
        : { ...c, tagIds: cleanedTagIds };
    });

  const normalizedActiveOrders = new Map<string, number>();
  for (const ln of normalizedLines) {
    const activeInLine = normalizeSequentialOrder(
      validCards.filter((c) => c.lineId === ln.id && !c.archivedAt),
    );
    for (const c of activeInLine) {
      normalizedActiveOrders.set(c.id, c.order);
    }
  }
  const normalizedCards: Card[] = validCards.map((c) => {
    const nextOrder = normalizedActiveOrders.get(c.id);
    return nextOrder !== undefined && nextOrder !== c.order
      ? { ...c, order: nextOrder }
      : c;
  });

  const merged: KanbanData = {
    schemaVersion: 1,
    workspaces: normalizedWorkspaces,
    boards: normalizedBoards,
    lines: normalizedLines,
    tags: dedupedTags,
    cards: normalizedCards,
  };

  const hasLocalOverlay =
    (wsMerged.localDiffApplied ||
      bdMerged.localDiffApplied ||
      lnMerged.localDiffApplied ||
      tgMerged.localDiffApplied ||
      cdMerged.localDiffApplied) &&
    JSON.stringify(merged) !== JSON.stringify(remote);

  return { merged, hasLocalOverlay };
}
