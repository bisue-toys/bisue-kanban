import { sortByOrder } from './orderRules';
import { isCardArchived, type KanbanData } from './types';

export interface AppRouteState {
  readonly view: 'board' | 'tags';
  readonly boardId: string | null;
  readonly cardId: string | null;
}

export interface ParsedHashRoute {
  readonly hasExplicitRoute: boolean;
  readonly route: AppRouteState;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseHashToRoute(rawHash: string): ParsedHashRoute {
  const withoutHash = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  const trimmed = withoutHash.trim();

  if (!trimmed || trimmed === '/') {
    return {
      hasExplicitRoute: false,
      route: { view: 'board', boardId: null, cardId: null },
    };
  }

  const [rawPath = '', rawQuery = ''] = trimmed.split('?');
  const cleanPath = rawPath.replace(/^\/+|\/+$/g, '');
  const segments = cleanPath ? cleanPath.split('/') : [];

  if (segments[0] === 'tags') {
    const params = new URLSearchParams(rawQuery);
    const fromBoard = params.get('board');
    return {
      hasExplicitRoute: true,
      route: {
        view: 'tags',
        boardId: fromBoard && fromBoard.trim() ? fromBoard.trim() : null,
        cardId: null,
      },
    };
  }

  if (segments[0] === 'boards' && segments[1]) {
    const boardId = safeDecode(segments[1]);
    if (segments[2] === 'cards' && segments[3]) {
      const cardId = safeDecode(segments[3]);
      return {
        hasExplicitRoute: true,
        route: {
          view: 'board',
          boardId,
          cardId,
        },
      };
    }

    return {
      hasExplicitRoute: true,
      route: {
        view: 'board',
        boardId,
        cardId: null,
      },
    };
  }

  return {
    hasExplicitRoute: false,
    route: { view: 'board', boardId: null, cardId: null },
  };
}

export function buildHashFromRoute(route: AppRouteState): string {
  if (route.view === 'tags') {
    return route.boardId
      ? `#/tags?board=${encodeURIComponent(route.boardId)}`
      : '#/tags';
  }

  if (route.boardId && route.cardId) {
    return `#/boards/${encodeURIComponent(route.boardId)}/cards/${encodeURIComponent(route.cardId)}`;
  }

  if (route.boardId) {
    return `#/boards/${encodeURIComponent(route.boardId)}`;
  }

  return '#/';
}

export function pickValidBoardId(
  data: KanbanData,
  preferredBoardId: string | null,
): string | null {
  if (
    preferredBoardId &&
    data.boards.some((board) => board.id === preferredBoardId)
  ) {
    return preferredBoardId;
  }
  const orderedWorkspaces = sortByOrder(data.workspaces);
  for (const ws of orderedWorkspaces) {
    const firstBoard = sortByOrder(
      data.boards.filter((b) => b.workspaceId === ws.id),
    )[0];
    if (firstBoard) return firstBoard.id;
  }
  return data.boards[0]?.id ?? null;
}

export function reconcileRouteWithData(
  route: AppRouteState,
  data: KanbanData,
  fallbackBoardId: string | null,
): AppRouteState {
  if (route.view === 'tags') {
    const validBoardId = pickValidBoardId(
      data,
      route.boardId ?? fallbackBoardId,
    );
    return {
      view: 'tags',
      boardId: validBoardId,
      cardId: null,
    };
  }

  if (route.cardId) {
    const matchedCard = data.cards.find(
      (card) => card.id === route.cardId && !isCardArchived(card),
    );
    if (matchedCard) {
      return {
        view: 'board',
        boardId: matchedCard.boardId,
        cardId: matchedCard.id,
      };
    }
  }

  const validBoardId = pickValidBoardId(
    data,
    route.boardId ?? fallbackBoardId,
  );
  return {
    view: 'board',
    boardId: validBoardId,
    cardId: null,
  };
}
