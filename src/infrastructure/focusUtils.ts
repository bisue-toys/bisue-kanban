/**
 * Restores keyboard focus to the first available surviving control after
 * an entity (card, line, board, workspace) is deleted or archived and its trigger unmounts.
 */
export function focusFallbackAfterRemoval(
  selectors: readonly string[],
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const attemptFocus = () => {
    const active = document.activeElement;
    const lostToBody =
      !active ||
      active === document.body ||
      active === document.documentElement ||
      !active.isConnected;
    if (!lostToBody) return;

    for (const selector of selectors) {
      const candidate = document.querySelector<HTMLElement>(selector);
      if (
        candidate &&
        !candidate.hasAttribute('disabled') &&
        !candidate.closest('[inert]')
      ) {
        candidate.focus();
        return;
      }
    }
  };

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(attemptFocus);
  });
}
