import { describe, expect, it } from 'vitest';
import {
  computeCoachmarkPosition,
  hasCompletedTutorial,
  markTutorialCompleted,
  resetTutorialCompletion,
  TUTORIAL_COMPLETED_STORAGE_KEY,
  TUTORIAL_STEPS,
} from './tutorialSteps';

describe('tutorialSteps', () => {
  it('defines a complete walkthrough covering all core Kanban features', () => {
    expect(TUTORIAL_STEPS.length).toBeGreaterThanOrEqual(8);
    const ids = TUTORIAL_STEPS.map((s) => s.id);
    expect(ids).toContain('workspaces-boards');
    expect(ids).toContain('board-lines');
    expect(ids).toContain('inline-add-card');
    expect(ids).toContain('card-detail-modal');
    expect(ids).toContain('board-filters');
    expect(ids).toContain('tag-management');
    expect(ids).toContain('backup-and-replay');
  });

  it('persists and reads tutorial completion state cleanly', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    expect(hasCompletedTutorial(mockStorage)).toBe(false);
    markTutorialCompleted(mockStorage);
    expect(store.get(TUTORIAL_COMPLETED_STORAGE_KEY)).toBe('1');
    expect(hasCompletedTutorial(mockStorage)).toBe(true);

    resetTutorialCompletion(mockStorage);
    expect(hasCompletedTutorial(mockStorage)).toBe(false);
  });

  it('clamps coachmark coordinates safely inside the viewport', () => {
    const viewport = { width: 1280, height: 800 };
    const cardSize = { width: 380, height: 260 };

    // Target near right-bottom edge -> flips/clamps within viewport bounds
    const pos = computeCoachmarkPosition(
      { top: 680, left: 1050, width: 200, height: 80 },
      viewport,
      cardSize,
      'right',
    );

    expect(pos.left).toBeGreaterThanOrEqual(16);
    expect(pos.left + cardSize.width).toBeLessThanOrEqual(1280 - 16);
    expect(pos.top).toBeGreaterThanOrEqual(16);
    expect(pos.top + cardSize.height).toBeLessThanOrEqual(800 - 16);
  });
});
