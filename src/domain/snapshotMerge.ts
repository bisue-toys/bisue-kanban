import type { KanbanData } from './types';

function entityChanged<T>(a: T | undefined, b: T | undefined): boolean {
  if (a === b) return false;
  if (!a || !b) return true;
  return JSON.stringify(a) !== JSON.stringify(b);
}

function mergeCollectionById<T extends { readonly id: string }>(
  baseItems: readonly T[],
  localItems: readonly T[],
  remoteItems: readonly T[],
): { readonly items: T[]; readonly localDiffApplied: boolean } {
  const baseMap = new Map(baseItems.map((item) => [item.id, item]));
  const localMap = new Map(localItems.map((item) => [item.id, item]));
  const mergedMap = new Map(remoteItems.map((item) => [item.id, item]));

  let localDiffApplied = false;

  // Propagate local deletions of entities that existed in base
  for (const baseId of baseMap.keys()) {
    if (!localMap.has(baseId) && mergedMap.has(baseId)) {
      mergedMap.delete(baseId);
      localDiffApplied = true;
    }
  }

  // Propagate local additions and local field modifications
  for (const [id, localItem] of localMap.entries()) {
    const baseItem = baseMap.get(id);
    if (!baseItem) {
      const remoteExisting = mergedMap.get(id);
      if (!remoteExisting || entityChanged(remoteExisting, localItem)) {
        mergedMap.set(id, localItem);
        localDiffApplied = true;
      }
    } else if (entityChanged(baseItem, localItem)) {
      const remoteExisting = mergedMap.get(id);
      if (entityChanged(remoteExisting, localItem)) {
        mergedMap.set(id, localItem);
        localDiffApplied = true;
      }
    }
  }

  return {
    items: Array.from(mergedMap.values()),
    localDiffApplied,
  };
}

/**
 * Reconciles an incoming sibling-tab `remote` snapshot with any concurrent
 * unsaved local edits relative to `base` (the last synced snapshot).
 * Enforces foreign-key invariants so deleted remote parents never leave orphan local children.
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
  const validWsIds = new Set(wsMerged.items.map((ws) => ws.id));

  const bdMerged = mergeCollectionById(
    base.boards,
    local.boards,
    remote.boards,
  );
  const validBoards = bdMerged.items.filter((b) =>
    validWsIds.has(b.workspaceId),
  );
  const validBoardById = new Map(validBoards.map((b) => [b.id, b]));

  const lnMerged = mergeCollectionById(base.lines, local.lines, remote.lines);
  const validLines = lnMerged.items.filter((l) =>
    validBoardById.has(l.boardId),
  );
  const validLineById = new Map(validLines.map((l) => [l.id, l]));

  const tgMerged = mergeCollectionById(base.tags, local.tags, remote.tags);
  const validTags = tgMerged.items.filter((t) => {
    if (t.scope.type === 'global') return true;
    if (t.scope.type === 'workspace') {
      return validWsIds.has(t.scope.workspaceId);
    }
    const bd = validBoardById.get(t.scope.boardId);
    return Boolean(bd && bd.workspaceId === t.scope.workspaceId);
  });
  const validTagIds = new Set(validTags.map((t) => t.id));

  const cdMerged = mergeCollectionById(base.cards, local.cards, remote.cards);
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
      const filteredTags = c.tagIds.filter((tid) => validTagIds.has(tid));
      return filteredTags.length === c.tagIds.length
        ? c
        : { ...c, tagIds: filteredTags };
    });

  const merged: KanbanData = {
    schemaVersion: 1,
    workspaces: wsMerged.items,
    boards: validBoards,
    lines: validLines,
    tags: validTags,
    cards: validCards,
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
