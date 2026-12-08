import { isCardArchived, type Card, type Line } from './types';

export function sortByOrder<T extends { readonly order: number }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => a.order - b.order);
}

export function reorderBoardLines(
  allLines: readonly Line[],
  boardId: string,
  activeLineId: string,
  overLineId: string,
): Line[] {
  if (activeLineId === overLineId) return [...allLines];

  const boardLines = sortByOrder(allLines.filter((l) => l.boardId === boardId));
  const fromIdx = boardLines.findIndex((l) => l.id === activeLineId);
  const toIdx = boardLines.findIndex((l) => l.id === overLineId);
  if (fromIdx < 0 || toIdx < 0) return [...allLines];

  const moved = boardLines[fromIdx];
  if (!moved) return [...allLines];

  const nextBoardLines = [...boardLines];
  nextBoardLines.splice(fromIdx, 1);
  nextBoardLines.splice(toIdx, 0, moved);

  const orderById = new Map<string, number>();
  nextBoardLines.forEach((line, index) => {
    orderById.set(line.id, index);
  });

  return allLines.map((line) => {
    const updatedOrder = orderById.get(line.id);
    return updatedOrder !== undefined ? { ...line, order: updatedOrder } : line;
  });
}

/**
 * Moves or reorders an active card within a line or across lines.
 * Preserves deterministic ordering even when filters hide intermediate cards
 * by inserting directly before/after the target `overCardId` in the full line order.
 */
export function moveOrReorderCard(
  allCards: readonly Card[],
  activeCardId: string,
  targetLineId: string,
  overCardId?: string,
): Card[] {
  const activeCard = allCards.find(
    (c) => c.id === activeCardId && !isCardArchived(c),
  );
  if (!activeCard) return [...allCards];

  const sourceLineId = activeCard.lineId;

  if (sourceLineId === targetLineId) {
    if (overCardId === activeCardId) return [...allCards];

    const lineCards = sortByOrder(
      allCards.filter((c) => c.lineId === sourceLineId && !isCardArchived(c)),
    );
    const fromIdx = lineCards.findIndex((c) => c.id === activeCardId);
    if (fromIdx < 0) return [...allCards];

    const reordered = [...lineCards];
    if (!overCardId) {
      if (fromIdx === lineCards.length - 1) return [...allCards];
      const [removed] = reordered.splice(fromIdx, 1);
      if (!removed) return [...allCards];
      reordered.push(removed);
    } else {
      const toIdx = lineCards.findIndex((c) => c.id === overCardId);
      if (toIdx < 0) return [...allCards];
      const [removed] = reordered.splice(fromIdx, 1);
      if (!removed) return [...allCards];
      reordered.splice(toIdx, 0, removed);
    }

    const nextOrders = new Map<string, number>();
    reordered.forEach((c, idx) => nextOrders.set(c.id, idx));

    return allCards.map((c) => {
      const nextOrder = nextOrders.get(c.id);
      return nextOrder !== undefined ? { ...c, order: nextOrder } : c;
    });
  }

  // Moving across different lines
  const sourceRemaining = sortByOrder(
    allCards.filter(
      (c) =>
        c.lineId === sourceLineId &&
        c.id !== activeCardId &&
        !isCardArchived(c),
    ),
  );
  const targetCards = sortByOrder(
    allCards.filter(
      (c) =>
        c.lineId === targetLineId &&
        c.id !== activeCardId &&
        !isCardArchived(c),
    ),
  );

  const movedCard: Card = { ...activeCard, lineId: targetLineId };
  const nextTarget = [...targetCards];

  if (overCardId) {
    const overIdx = nextTarget.findIndex((c) => c.id === overCardId);
    if (overIdx >= 0) {
      nextTarget.splice(overIdx, 0, movedCard);
    } else {
      nextTarget.push(movedCard);
    }
  } else {
    nextTarget.push(movedCard);
  }

  const updates = new Map<string, { lineId: string; order: number }>();
  sourceRemaining.forEach((c, idx) =>
    updates.set(c.id, { lineId: sourceLineId, order: idx }),
  );
  nextTarget.forEach((c, idx) =>
    updates.set(c.id, { lineId: targetLineId, order: idx }),
  );

  return allCards.map((c) => {
    const upd = updates.get(c.id);
    return upd ? { ...c, lineId: upd.lineId, order: upd.order } : c;
  });
}
