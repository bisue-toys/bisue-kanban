import {
  useCallback,
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react';

export interface ModalDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onAfterClose?: () => void;
  readonly ariaLabelledBy?: string;
  readonly ariaLabel?: string;
  readonly maxWidthClassName?: string;
  readonly closeOnBackdropClick?: boolean;
  readonly closeOnEscape?: boolean;
  readonly canCancelOnEscape?: () => boolean;
  readonly children: ReactNode;
}

const supportsNativeClosedBy =
  typeof HTMLDialogElement !== 'undefined' &&
  'closedBy' in HTMLDialogElement.prototype;

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) {
    return cachedDisplayTransitionSupport;
  }
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText =
    'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  );
}

export function ModalDialog({
  open,
  onClose,
  onAfterClose,
  ariaLabelledBy,
  ariaLabel,
  maxWidthClassName = 'max-w-lg',
  closeOnBackdropClick = true,
  closeOnEscape = true,
  canCancelOnEscape,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const closingInFlightRef = useRef(false);
  const suppressNextCloseCallbackRef = useRef(false);
  const closeGenerationRef = useRef(0);
  const latestOpenRef = useRef(open);
  latestOpenRef.current = open;

  const animateCloseDialog = useCallback(
    async (dialog: HTMLDialogElement, suppressCloseCallback: boolean) => {
      if (!dialog.open || closingInFlightRef.current) return;
      const closeGen = ++closeGenerationRef.current;
      closingInFlightRef.current = true;
      if (suppressCloseCallback) {
        suppressNextCloseCallbackRef.current = true;
      }

      try {
        if (!supportsTopLayerExit()) {
          dialog.setAttribute('data-closing', '');
          const animations =
            typeof dialog.getAnimations === 'function'
              ? dialog.getAnimations({ subtree: true })
              : [];
          if (animations.length > 0) {
            await Promise.race([
              Promise.allSettled(animations.map((anim) => anim.finished)),
              new Promise((resolve) => setTimeout(resolve, 260)),
            ]);
          }
          // Abort closing if the modal was reopened while the exit animation was in flight
          if (
            closeGen !== closeGenerationRef.current ||
            latestOpenRef.current
          ) {
            dialog.removeAttribute('data-closing');
            return;
          }
          dialog.removeAttribute('data-closing');
        }
        if (
          closeGen !== closeGenerationRef.current ||
          latestOpenRef.current
        ) {
          return;
        }
        if (dialog.open) {
          dialog.close();
        } else {
          suppressNextCloseCallbackRef.current = false;
        }
      } finally {
        if (closeGen === closeGenerationRef.current) {
          closingInFlightRef.current = false;
        }
      }
    },
    [],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      // Cancel any in-flight exit animation even if `dialog.open` is still true during the 220ms transition
      closeGenerationRef.current += 1;
      dialog.removeAttribute('data-closing');
      closingInFlightRef.current = false;
      suppressNextCloseCallbackRef.current = false;
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      // Parent already transitioned `open` to false (e.g., ConfirmDialog onConfirm); do not fire `onClose` again on native close
      void animateCloseDialog(dialog, true);
    }
  }, [open, animateCloseDialog]);

  // Guarantee native dialog.close() focus restoration even if parent unmounts abruptly
  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) {
        suppressNextCloseCallbackRef.current = true;
        dialog.close();
      }
    };
  }, []);

  const isPointerOutsideDialog = (
    event: ReactPointerEvent<HTMLDialogElement>,
    dialog: HTMLDialogElement,
  ): boolean => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDialogElement>) => {
    if (!closeOnBackdropClick || supportsNativeClosedBy) return;
    const dialog = dialogRef.current;
    if (!dialog || event.target !== dialog) {
      pressedOutsideRef.current = false;
      return;
    }
    pressedOutsideRef.current = isPointerOutsideDialog(event, dialog);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDialogElement>) => {
    if (!closeOnBackdropClick || supportsNativeClosedBy) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (
      pressedOutsideRef.current &&
      event.target === dialog &&
      isPointerOutsideDialog(event, dialog)
    ) {
      void animateCloseDialog(dialog, false);
    }
    pressedOutsideRef.current = false;
  };

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    if (!closeOnEscape || (canCancelOnEscape && !canCancelOnEscape())) {
      event.preventDefault();
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog || supportsTopLayerExit()) return;
    event.preventDefault();
    void animateCloseDialog(dialog, false);
  };

  const closedByMode = !closeOnEscape
    ? 'none'
    : closeOnBackdropClick
      ? 'any'
      : 'closerequest';
  const closedByAttr = { closedby: closedByMode } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      {...closedByAttr}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      onCancel={handleCancel}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = '';
          dialogRef.current.removeAttribute('data-closing');
        }
        closingInFlightRef.current = false;
        const wasSuppressed = suppressNextCloseCallbackRef.current;
        suppressNextCloseCallbackRef.current = false;
        if (!wasSuppressed) {
          onClose();
        }
        if (!latestOpenRef.current) {
          onAfterClose?.();
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-hidden ${maxWidthClassName} rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl open:flex open:flex-col`}
    >
      {children}
    </dialog>
  );
}
