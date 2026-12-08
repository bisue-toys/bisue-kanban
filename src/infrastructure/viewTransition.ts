import { flushSync } from 'react-dom';

interface DocumentWithViewTransition {
  startViewTransition?: (callback: () => void) => {
    readonly finished: Promise<void>;
  };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Wraps a React state update inside the native View Transitions API when supported
 * and reduced-motion is not requested, optionally routing focus after completion
 * (modern-web-guidance: same-document-transitions).
 */
export function runWithViewTransition(
  updateState: () => void,
  options?: { readonly focusSelectorAfter?: string; readonly skip?: boolean },
): void {
  const doc =
    typeof document !== 'undefined'
      ? (document as unknown as DocumentWithViewTransition)
      : null;

  const routeFocusIfRequested = () => {
    if (!options?.focusSelectorAfter || typeof document === 'undefined') return;
    const target = document.querySelector<HTMLElement>(
      options.focusSelectorAfter,
    );
    target?.focus({ preventScroll: true });
  };

  if (
    options?.skip ||
    !doc ||
    typeof doc.startViewTransition !== 'function' ||
    prefersReducedMotion()
  ) {
    updateState();
    requestAnimationFrame(routeFocusIfRequested);
    return;
  }

  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        updateState();
      });
    });
    void transition.finished.finally(routeFocusIfRequested);
  } catch {
    updateState();
    requestAnimationFrame(routeFocusIfRequested);
  }
}
