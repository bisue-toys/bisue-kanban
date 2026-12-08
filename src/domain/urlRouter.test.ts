import { describe, expect, it } from 'vitest';
import { createInitialKanbanData, createSampleKanbanData } from './seed';
import {
  buildHashFromRoute,
  parseHashToRoute,
  reconcileRouteWithData,
} from './urlRouter';

describe('urlRouter', () => {
  it('parses and builds board, card modal, and tag management hash routes', () => {
    const boardHash = buildHashFromRoute({
      view: 'board',
      boardId: 'bd_100',
      cardId: null,
    });
    expect(boardHash).toBe('#/boards/bd_100');
    expect(parseHashToRoute(boardHash)).toEqual({
      hasExplicitRoute: true,
      route: { view: 'board', boardId: 'bd_100', cardId: null },
    });

    const cardModalHash = buildHashFromRoute({
      view: 'board',
      boardId: 'bd_100',
      cardId: 'cd_555',
    });
    expect(cardModalHash).toBe('#/boards/bd_100/cards/cd_555');
    expect(parseHashToRoute(cardModalHash)).toEqual({
      hasExplicitRoute: true,
      route: { view: 'board', boardId: 'bd_100', cardId: 'cd_555' },
    });

    const tagHash = buildHashFromRoute({
      view: 'tags',
      boardId: 'bd_100',
      cardId: null,
    });
    expect(tagHash).toBe('#/tags?board=bd_100');
    expect(parseHashToRoute(tagHash)).toEqual({
      hasExplicitRoute: true,
      route: { view: 'tags', boardId: 'bd_100', cardId: null },
    });
  });

  it('restores exact open card modal and board when refreshing on a valid card URL', () => {
    const data = createSampleKanbanData('2026-12-08T00:00:00Z');
    const targetCard = data.cards[0]!;

    const parsed = parseHashToRoute(
      `#/boards/${targetCard.boardId}/cards/${targetCard.id}`,
    );
    const reconciled = reconcileRouteWithData(parsed.route, data, null);

    expect(reconciled).toEqual({
      view: 'board',
      boardId: targetCard.boardId,
      cardId: targetCard.id,
    });
  });

  it('falls back safely to the board view if a card in the URL was deleted', () => {
    const data = createInitialKanbanData('2026-12-08T00:00:00Z');
    const boardId = data.boards[0]!.id;

    const parsed = parseHashToRoute(`#/boards/${boardId}/cards/cd_deleted_999`);
    const reconciled = reconcileRouteWithData(parsed.route, data, null);

    expect(reconciled).toEqual({
      view: 'board',
      boardId,
      cardId: null,
    });
  });
});
