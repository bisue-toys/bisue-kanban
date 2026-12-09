import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Archive,
  ArrowRightLeft,
  Copy,
  Maximize2,
  MoreHorizontal,
  Pencil,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react';
import type { Card, Line, Tag } from '../../domain/types';
import { TagBadge } from '../ui/TagBadge';

export interface CardContextMenuHandle {
  readonly openAtPoint: (
    clientX: number,
    clientY: number,
    enterFirstItem: boolean,
  ) => void;
  readonly openAtTrigger: (enterFirstItem: boolean) => void;
}

export interface CardContextMenuProps {
  readonly card: Card;
  readonly availableTags: readonly Tag[];
  readonly boardLines: readonly Line[];
  readonly onOpenDetail: (cardId: string) => void;
  readonly onStartInlineRename: () => void;
  readonly onDuplicateCard: (cardId: string) => void;
  readonly onToggleCardTag: (cardId: string, tagId: string) => void;
  readonly onOpenTagManagement: () => void;
  readonly onMoveCardToLine: (cardId: string, targetLineId: string) => void;
  readonly onArchiveCard: (cardId: string) => void;
  readonly onRequestDeleteCard: (card: Card) => void;
}

type PopoverCapableElement = HTMLElement & {
  showPopover?: (options?: { source?: HTMLElement }) => void;
  hidePopover?: () => void;
  togglePopover?: () => void;
};

const supportsInvokerCommands =
  typeof HTMLButtonElement !== 'undefined' &&
  'commandForElement' in HTMLButtonElement.prototype;

const supportsCssAnchorPositioning =
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('position-area: block-end');

const supportsToggleEventSource =
  typeof ToggleEvent !== 'undefined' && 'source' in ToggleEvent.prototype;

const supportsNativeFocusGroup =
  typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;

let sharedBodyCursorAnchor: HTMLSpanElement | null = null;

function getSharedBodyCursorAnchor(): HTMLSpanElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (!sharedBodyCursorAnchor || !document.body.contains(sharedBodyCursorAnchor)) {
    const span = document.createElement('span');
    span.className = 'kb-menu-anchor';
    span.setAttribute('aria-hidden', 'true');
    document.body.appendChild(span);
    sharedBodyCursorAnchor = span;
  }
  return sharedBodyCursorAnchor;
}

function isPopoverOpen(el: HTMLElement | null): boolean {
  if (!el) return false;
  try {
    return el.matches(':popover-open');
  } catch {
    return false;
  }
}

function getOwnEnabledMenuItems(groupEl: HTMLElement | null): HTMLButtonElement[] {
  if (!groupEl) return [];
  return Array.from(groupEl.querySelectorAll('button')).filter(
    (btn) =>
      btn.closest('[focusgroup]') === groupEl &&
      !btn.disabled &&
      btn.getAttribute('aria-disabled') !== 'true',
  );
}

function positionFixedFallback(
  popoverEl: HTMLElement,
  anchorRect: { left: number; top: number; right: number; bottom: number },
  kind: 'cursor' | 'button' | 'submenu',
  hasNativeSourceAnchor = false,
): void {
  if (
    supportsCssAnchorPositioning &&
    supportsToggleEventSource &&
    hasNativeSourceAnchor
  ) {
    popoverEl.style.removeProperty('position-area');
    popoverEl.style.removeProperty('position');
    popoverEl.style.removeProperty('margin');
    popoverEl.style.removeProperty('inset');
    popoverEl.style.removeProperty('left');
    popoverEl.style.removeProperty('top');
    return;
  }

  // Override `@supports (position-area: block-end)` rule in Chrome 129-134 when no implicit anchor source exists
  popoverEl.style.setProperty('position-area', 'none');
  popoverEl.style.position = 'fixed';
  popoverEl.style.margin = '0';
  popoverEl.style.inset = 'auto';

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rect = popoverEl.getBoundingClientRect();
  const menuW = rect.width || 208;
  const menuH = rect.height || 240;
  const pad = 8;

  let left = anchorRect.left;
  let top = anchorRect.bottom + 4;

  if (kind === 'cursor') {
    left = anchorRect.left;
    top = anchorRect.top;
    if (left + menuW > vw - pad) left = Math.max(pad, vw - menuW - pad);
    if (top + menuH > vh - pad) top = Math.max(pad, anchorRect.top - menuH);
  } else if (kind === 'button') {
    left = anchorRect.right - menuW;
    top = anchorRect.bottom + 4;
    if (left < pad) left = pad;
    if (left + menuW > vw - pad) left = Math.max(pad, vw - menuW - pad);
    if (top + menuH > vh - pad) {
      top = Math.max(pad, anchorRect.top - menuH - 4);
    }
  } else {
    // submenu beside trigger
    left = anchorRect.right + 4;
    top = anchorRect.top;
    if (left + menuW > vw - pad) {
      left = Math.max(pad, anchorRect.left - menuW - 4);
    }
    if (top + menuH > vh - pad) {
      top = Math.max(pad, vh - menuH - pad);
    }
  }

  popoverEl.style.left = `${Math.round(left)}px`;
  popoverEl.style.top = `${Math.round(top)}px`;
}

function showPopoverWithSource(
  popover: PopoverCapableElement,
  source: HTMLElement,
): void {
  if (typeof popover.showPopover !== 'function') return;
  try {
    popover.showPopover({ source });
  } catch {
    popover.showPopover();
  }
}

export const CardContextMenu = forwardRef<
  CardContextMenuHandle,
  CardContextMenuProps
>(function CardContextMenu(
  {
    card,
    availableTags,
    boardLines,
    onOpenDetail,
    onStartInlineRename,
    onDuplicateCard,
    onToggleCardTag,
    onOpenTagManagement,
    onMoveCardToLine,
    onArchiveCard,
    onRequestDeleteCard,
  },
  ref,
) {
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const rootMenuId = `${baseId}-menu`;
  const tagSubTriggerId = `${baseId}-tag-trigger`;
  const tagSubMenuId = `${baseId}-tag-menu`;
  const moveSubTriggerId = `${baseId}-move-trigger`;
  const moveSubMenuId = `${baseId}-move-menu`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rootPopoverRef = useRef<HTMLDivElement | null>(null);
  const rootGroupRef = useRef<HTMLDivElement | null>(null);
  const rootHasNativeSourceRef = useRef(false);

  const tagSubTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tagSubPopoverRef = useRef<HTMLDivElement | null>(null);
  const tagSubGroupRef = useRef<HTMLDivElement | null>(null);

  const moveSubTriggerRef = useRef<HTMLButtonElement | null>(null);
  const moveSubPopoverRef = useRef<HTMLDivElement | null>(null);
  const moveSubGroupRef = useRef<HTMLDivElement | null>(null);

  const enterOnOpenRef = useRef(false);
  const handledCheckboxKeyRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const restoreFocusTargetRef = useRef<HTMLElement | null>(null);
  const hoverPreviewTimerRef = useRef<number | null>(null);

  const [isRootOpen, setIsRootOpen] = useState(false);
  const [isTagSubOpen, setIsTagSubOpen] = useState(false);
  const [isMoveSubOpen, setIsMoveSubOpen] = useState(false);

  const otherLines = boardLines.filter((l) => l.id !== card.lineId);
  const attachedTagSet = new Set(card.tagIds);

  const closeAllMenus = useCallback((restoreFocus = false) => {
    (tagSubPopoverRef.current as PopoverCapableElement | null)?.hidePopover?.();
    (moveSubPopoverRef.current as PopoverCapableElement | null)?.hidePopover?.();
    (rootPopoverRef.current as PopoverCapableElement | null)?.hidePopover?.();
    if (restoreFocus && restoreFocusTargetRef.current) {
      restoreFocusTargetRef.current.focus({ preventScroll: true });
    }
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      openAtPoint(clientX: number, clientY: number, enterFirstItem: boolean) {
        const anchor = getSharedBodyCursorAnchor();
        const popover = rootPopoverRef.current as PopoverCapableElement | null;
        if (!anchor || !popover) return;

        restoreFocusTargetRef.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : triggerRef.current;

        anchor.style.left = `${clientX}px`;
        anchor.style.top = `${clientY}px`;
        lastPointRef.current = { x: clientX, y: clientY };
        popover.dataset.source = 'cursor';
        enterOnOpenRef.current = enterFirstItem;

        if (isPopoverOpen(popover)) {
          popover.hidePopover?.();
        }
        showPopoverWithSource(popover, anchor);
      },
      openAtTrigger(enterFirstItem: boolean) {
        const trigger = triggerRef.current;
        const popover = rootPopoverRef.current as PopoverCapableElement | null;
        if (!trigger || !popover) return;

        restoreFocusTargetRef.current = trigger;
        lastPointRef.current = null;
        popover.dataset.source = 'button';
        enterOnOpenRef.current = enterFirstItem;

        if (!isPopoverOpen(popover)) {
          showPopoverWithSource(popover, trigger);
        } else if (enterFirstItem) {
          getOwnEnabledMenuItems(rootGroupRef.current)[0]?.focus({
            preventScroll: true,
          });
        }
      },
    }),
    [],
  );

  // Always attach explicit ARIA menu / menuitem roles (even when `focusgroup` is present) so AT hierarchy stays valid
  const menuRole = 'menu' as const;
  const itemRole = 'menuitem' as const;

  // Root popover beforetoggle / toggle synchronization
  useEffect(() => {
    const popover = rootPopoverRef.current;
    if (!popover) return;

    const handleBeforeToggle = (event: Event) => {
      const te = event as ToggleEvent & { source?: Element | null };
      if (te.newState === 'open' && te.source) {
        popover.dataset.source =
          te.source.tagName.toLowerCase() === 'button' ? 'button' : 'cursor';
      }
    };

    const handleToggle = (event: Event) => {
      const te = event as ToggleEvent & { source?: Element | null };
      const open = te.newState === 'open';
      rootHasNativeSourceRef.current = Boolean(te.source);
      setIsRootOpen(open);

      if (!open) {
        setIsTagSubOpen(false);
        setIsMoveSubOpen(false);
        enterOnOpenRef.current = false;
        if (hoverPreviewTimerRef.current !== null) {
          window.clearTimeout(hoverPreviewTimerRef.current);
          hoverPreviewTimerRef.current = null;
        }
      }
    };

    popover.addEventListener('beforetoggle', handleBeforeToggle);
    popover.addEventListener('toggle', handleToggle);
    return () => {
      popover.removeEventListener('beforetoggle', handleBeforeToggle);
      popover.removeEventListener('toggle', handleToggle);
    };
  }, []);

  // Position and focus lazily mounted root menu items synchronously before paint once `isRootOpen` turns true
  useLayoutEffect(() => {
    if (!isRootOpen) return;
    const popover = rootPopoverRef.current;
    if (!popover) return;

    const mode = popover.dataset.source === 'button' ? 'button' : 'cursor';
    if (mode === 'cursor' && lastPointRef.current) {
      positionFixedFallback(
        popover,
        {
          left: lastPointRef.current.x,
          top: lastPointRef.current.y,
          right: lastPointRef.current.x,
          bottom: lastPointRef.current.y,
        },
        'cursor',
        rootHasNativeSourceRef.current,
      );
    } else if (triggerRef.current) {
      positionFixedFallback(
        popover,
        triggerRef.current.getBoundingClientRect(),
        'button',
        rootHasNativeSourceRef.current,
      );
    }

    if (enterOnOpenRef.current) {
      enterOnOpenRef.current = false;
      getOwnEnabledMenuItems(rootGroupRef.current)[0]?.focus({
        preventScroll: true,
      });
    }
  }, [isRootOpen]);

  // Submenu toggle synchronization (re-binds when `isRootOpen` mounts submenu popovers)
  useEffect(() => {
    if (!isRootOpen) return;
    const tagPop = tagSubPopoverRef.current;
    const movePop = moveSubPopoverRef.current;

    const onTagToggle = (e: Event) => {
      const te = e as ToggleEvent & { source?: Element | null };
      const open = te.newState === 'open';
      setIsTagSubOpen(open);
      if (open && tagPop && tagSubTriggerRef.current) {
        positionFixedFallback(
          tagPop,
          tagSubTriggerRef.current.getBoundingClientRect(),
          'submenu',
          Boolean(te.source),
        );
      }
    };

    const onMoveToggle = (e: Event) => {
      const te = e as ToggleEvent & { source?: Element | null };
      const open = te.newState === 'open';
      setIsMoveSubOpen(open);
      if (open && movePop && moveSubTriggerRef.current) {
        positionFixedFallback(
          movePop,
          moveSubTriggerRef.current.getBoundingClientRect(),
          'submenu',
          Boolean(te.source),
        );
      }
    };

    tagPop?.addEventListener('toggle', onTagToggle);
    movePop?.addEventListener('toggle', onMoveToggle);
    return () => {
      tagPop?.removeEventListener('toggle', onTagToggle);
      movePop?.removeEventListener('toggle', onMoveToggle);
    };
  }, [isRootOpen, otherLines.length]);

  // Close menus if focus moves completely outside the menu system or if the board scrolls/resizes underneath
  useEffect(() => {
    if (!isRootOpen) return;
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        triggerRef.current?.contains(target) ||
        rootPopoverRef.current?.contains(target)
      ) {
        return;
      }
      closeAllMenus(false);
    };
    const handleExternalScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (
        target &&
        (rootPopoverRef.current?.contains(target) ||
          tagSubPopoverRef.current?.contains(target) ||
          moveSubPopoverRef.current?.contains(target))
      ) {
        return;
      }
      closeAllMenus(false);
    };
    const handleResize = () => closeAllMenus(false);

    document.addEventListener('focusin', handleFocusIn);
    window.addEventListener('scroll', handleExternalScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('scroll', handleExternalScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isRootOpen, closeAllMenus]);

  const startSafeTriangleBridge = (
    submenu: HTMLDivElement | null,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (
      !submenu ||
      typeof window.matchMedia !== 'function' ||
      !window.matchMedia('(hover: hover)').matches ||
      !isPopoverOpen(submenu)
    ) {
      return;
    }

    const rect = submenu.getBoundingClientRect();
    const isLeft = event.clientX < rect.left;
    if (!isLeft && event.clientX <= rect.right) return;

    submenu.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`);
    submenu.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`);
    submenu.dataset.bridge = '';

    let lastX = event.clientX;
    let timer: number | undefined;

    const stop = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      submenu.removeEventListener('pointermove', extend);
      submenu.removeAttribute('data-bridge');
    };

    const extend = (moveEvent: PointerEvent) => {
      if (
        moveEvent.target !== submenu ||
        (isLeft ? moveEvent.clientX < lastX : moveEvent.clientX > lastX)
      ) {
        stop();
        return;
      }
      lastX = moveEvent.clientX;
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(stop, 300);
    };

    timer = window.setTimeout(stop, 300);
    submenu.addEventListener('pointermove', extend);
    submenu.addEventListener('toggle', stop, { once: true });
  };

  const previewSubmenu = (
    which: 'tags' | 'move',
    focusFirstItem = false,
  ) => {
    const targetPop = (
      which === 'tags' ? tagSubPopoverRef.current : moveSubPopoverRef.current
    ) as PopoverCapableElement | null;
    const targetTrigger =
      which === 'tags' ? tagSubTriggerRef.current : moveSubTriggerRef.current;
    const targetGroup =
      which === 'tags' ? tagSubGroupRef.current : moveSubGroupRef.current;
    const siblingPop = (
      which === 'tags' ? moveSubPopoverRef.current : tagSubPopoverRef.current
    ) as PopoverCapableElement | null;

    if (!targetPop || !targetTrigger) return;
    if (isPopoverOpen(siblingPop)) {
      siblingPop?.hidePopover?.();
    }
    if (!isPopoverOpen(targetPop)) {
      showPopoverWithSource(targetPop, targetTrigger);
    }
    if (focusFirstItem) {
      window.requestAnimationFrame(() => {
        getOwnEnabledMenuItems(targetGroup)[0]?.focus({ preventScroll: true });
      });
    }
  };

  const handleGroupKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    groupEl: HTMLDivElement | null,
    submenuContext?: {
      popover: HTMLDivElement | null;
      parentTrigger: HTMLButtonElement | null;
    },
  ) => {
    if (event.key === 'Tab') {
      closeAllMenus(false);
      return;
    }

    if (
      submenuContext &&
      (event.key === 'Escape' || event.key === 'ArrowLeft')
    ) {
      event.preventDefault();
      event.stopPropagation();
      submenuContext.parentTrigger?.focus({ preventScroll: true });
      (submenuContext.popover as PopoverCapableElement | null)?.hidePopover?.();
      return;
    }

    if (!submenuContext && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeAllMenus(true);
      return;
    }

    const items = getOwnEnabledMenuItems(groupEl);
    if (items.length === 0) return;
    const currentIdx = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      const targetIdx = event.key === 'Home' ? 0 : items.length - 1;
      items[targetIdx]?.focus({ preventScroll: true });
      return;
    }

    if (
      !supportsNativeFocusGroup &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    ) {
      event.preventDefault();
      event.stopPropagation();
      const base = currentIdx < 0 ? 0 : currentIdx;
      const nextIdx =
        (base + (event.key === 'ArrowUp' ? -1 : 1) + items.length) %
        items.length;
      items[nextIdx]?.focus({ preventScroll: true });
    }
  };

  const handlePlainItemPointerMove = (
    event: ReactPointerEvent<HTMLButtonElement>,
    closeSubmenus: boolean,
  ) => {
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    if (!hit || !event.currentTarget.contains(hit)) return;
    event.currentTarget.focus({ preventScroll: true });
    if (closeSubmenus) {
      if (hoverPreviewTimerRef.current !== null) {
        window.clearTimeout(hoverPreviewTimerRef.current);
        hoverPreviewTimerRef.current = null;
      }
      (tagSubPopoverRef.current as PopoverCapableElement | null)?.hidePopover?.();
      (moveSubPopoverRef.current as PopoverCapableElement | null)?.hidePopover?.();
    }
  };

  const invokerRootAttrs = supportsInvokerCommands
    ? ({
        commandfor: rootMenuId,
        command: 'toggle-popover',
      } as Record<string, string>)
    : {};

  const focusGroupAttr = {
    focusgroup: 'menu nomemory',
  } as Record<string, string>;

  const popoverAutoAttr = {
    popover: 'auto',
  } as Record<string, string>;

  return (
    <div
      className="relative shrink-0"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Always-visible >= 24x24 CSS px menu trigger button immediately preceding its popover */}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isRootOpen}
        aria-label={`${card.title} 작업 메뉴`}
        title="카드 작업 메뉴 (우클릭 가능)"
        {...invokerRootAttrs}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            enterOnOpenRef.current = true;
            const pop = rootPopoverRef.current as PopoverCapableElement | null;
            if (pop && !isPopoverOpen(pop)) {
              pop.dataset.source = 'button';
              showPopoverWithSource(pop, e.currentTarget);
            } else {
              getOwnEnabledMenuItems(rootGroupRef.current)[0]?.focus({
                preventScroll: true,
              });
            }
          } else if (e.key === 'Enter' || e.key === ' ') {
            enterOnOpenRef.current = true;
          }
        }}
        onClick={() => {
          if (rootPopoverRef.current) {
            rootPopoverRef.current.dataset.source = 'button';
          }
          restoreFocusTargetRef.current = triggerRef.current;
          if (!supportsInvokerCommands) {
            const pop = rootPopoverRef.current as PopoverCapableElement | null;
            if (pop) {
              if (isPopoverOpen(pop)) pop.hidePopover?.();
              else if (triggerRef.current) {
                showPopoverWithSource(pop, triggerRef.current);
              }
            }
          }
        }}
        className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
          isRootOpen
            ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
            : 'border-transparent bg-slate-100/75 text-slate-500 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-800'
        }`}
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>

      {/* Root Context Menu Popover — menu items & submenu popovers mount lazily only when open (eliminating ~95 hidden DOM nodes per closed card) */}
      <div
        ref={rootPopoverRef}
        id={rootMenuId}
        {...popoverAutoAttr}
        className="kb-menu-popover"
      >
        {isRootOpen ? (
          <>
            <div
              ref={rootGroupRef}
              {...focusGroupAttr}
              role={menuRole}
              aria-labelledby={triggerId}
              onKeyDown={(e) => handleGroupKeyDown(e, rootGroupRef.current)}
              className="kb-menu-group"
            >
              <button
                type="button"
                role={itemRole}
                onPointerMove={(e) => handlePlainItemPointerMove(e, true)}
                onClick={() => {
                  closeAllMenus(false);
                  onOpenDetail(card.id);
                }}
              >
                <Maximize2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>상세 모달 열기</span>
              </button>

              <button
                type="button"
                role={itemRole}
                onPointerMove={(e) => handlePlainItemPointerMove(e, true)}
                onClick={() => {
                  closeAllMenus(false);
                  onStartInlineRename();
                }}
              >
                <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>제목 빠른 수정</span>
              </button>

              <button
                type="button"
                role={itemRole}
                onPointerMove={(e) => handlePlainItemPointerMove(e, true)}
                onClick={() => {
                  closeAllMenus(true);
                  onDuplicateCard(card.id);
                }}
              >
                <Copy className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                <span>카드 복제</span>
              </button>

              <hr aria-hidden="true" />

              {/* Submenu 1 Trigger: Quick Tag Checkboxes */}
              <button
                ref={tagSubTriggerRef}
                id={tagSubTriggerId}
                type="button"
                role={itemRole}
                aria-haspopup="menu"
                aria-expanded={isTagSubOpen}
                onPointerMove={(e) => {
                  const hit = document.elementFromPoint(e.clientX, e.clientY);
                  if (!hit || !e.currentTarget.contains(hit)) return;
                  e.currentTarget.focus({ preventScroll: true });
                  if (hoverPreviewTimerRef.current !== null) {
                    window.clearTimeout(hoverPreviewTimerRef.current);
                  }
                  hoverPreviewTimerRef.current = window.setTimeout(() => {
                    previewSubmenu('tags', false);
                  }, 110);
                }}
                onPointerLeave={(e) =>
                  startSafeTriangleBridge(tagSubPopoverRef.current, e)
                }
                onKeyDown={(e) => {
                  if (
                    e.key === 'ArrowRight' ||
                    e.key === 'Enter' ||
                    e.key === ' '
                  ) {
                    e.preventDefault();
                    e.stopPropagation();
                    previewSubmenu('tags', true);
                  }
                }}
                onClick={(e) => {
                  previewSubmenu('tags', e.detail === 0);
                }}
              >
                <TagIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>태그 빠른 변경</span>
                <span className="kb-menu-hint" aria-hidden="true">
                  ›
                </span>
              </button>

              {/* Submenu 2 Trigger: Quick Move to Another Line */}
              {otherLines.length > 0 ? (
                <button
                  ref={moveSubTriggerRef}
                  id={moveSubTriggerId}
                  type="button"
                  role={itemRole}
                  aria-haspopup="menu"
                  aria-expanded={isMoveSubOpen}
                  onPointerMove={(e) => {
                    const hit = document.elementFromPoint(e.clientX, e.clientY);
                    if (!hit || !e.currentTarget.contains(hit)) return;
                    e.currentTarget.focus({ preventScroll: true });
                    if (hoverPreviewTimerRef.current !== null) {
                      window.clearTimeout(hoverPreviewTimerRef.current);
                    }
                    hoverPreviewTimerRef.current = window.setTimeout(() => {
                      previewSubmenu('move', false);
                    }, 110);
                  }}
                  onPointerLeave={(e) =>
                    startSafeTriangleBridge(moveSubPopoverRef.current, e)
                  }
                  onKeyDown={(e) => {
                    if (
                      e.key === 'ArrowRight' ||
                      e.key === 'Enter' ||
                      e.key === ' '
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      previewSubmenu('move', true);
                    }
                  }}
                  onClick={(e) => {
                    previewSubmenu('move', e.detail === 0);
                  }}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>다른 라인으로 이동</span>
                  <span className="kb-menu-hint" aria-hidden="true">
                    ›
                  </span>
                </button>
              ) : null}

              <hr aria-hidden="true" />

              <button
                type="button"
                role={itemRole}
                onPointerMove={(e) => handlePlainItemPointerMove(e, true)}
                onClick={() => {
                  closeAllMenus(false);
                  onArchiveCard(card.id);
                }}
              >
                <Archive className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                <span>보관함으로 이동</span>
              </button>

              <button
                type="button"
                role={itemRole}
                className="kb-menu-danger"
                onPointerMove={(e) => handlePlainItemPointerMove(e, true)}
                onClick={() => {
                  closeAllMenus(false);
                  onRequestDeleteCard(card);
                }}
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>카드 삭제</span>
              </button>
            </div>

            {/* Submenu popovers are siblings of `<div role="menu">` inside `rootPopoverRef` so HTML Popover API
                nested auto-stacking works in every engine while WAI-ARIA `role="menu"` ownership stays 100% valid */}
            <div
              ref={tagSubPopoverRef}
              id={tagSubMenuId}
              {...popoverAutoAttr}
              className="kb-menu-popover kb-submenu-popover"
            >
              <div
                ref={tagSubGroupRef}
                {...focusGroupAttr}
                role={menuRole}
                aria-labelledby={tagSubTriggerId}
                onKeyDown={(e) =>
                  handleGroupKeyDown(e, tagSubGroupRef.current, {
                    popover: tagSubPopoverRef.current,
                    parentTrigger: tagSubTriggerRef.current,
                  })
                }
                className="kb-menu-group max-h-64 overflow-y-auto"
              >
                {availableTags.map((tag) => {
                  const checked = attachedTagSet.has(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={checked}
                      onPointerMove={(e) =>
                        handlePlainItemPointerMove(e, false)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          handledCheckboxKeyRef.current = true;
                          onToggleCardTag(card.id, tag.id);
                          closeAllMenus(true);
                        } else if (e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          handledCheckboxKeyRef.current = true;
                          onToggleCardTag(card.id, tag.id);
                        }
                      }}
                      onClick={() => {
                        if (handledCheckboxKeyRef.current) {
                          handledCheckboxKeyRef.current = false;
                          return;
                        }
                        onToggleCardTag(card.id, tag.id);
                      }}
                    >
                      <TagBadge tag={tag} showDot />
                    </button>
                  );
                })}

                {availableTags.length > 0 ? <hr aria-hidden="true" /> : null}

                <button
                  type="button"
                  role={itemRole}
                  onPointerMove={(e) => handlePlainItemPointerMove(e, false)}
                  onClick={() => {
                    closeAllMenus(false);
                    onOpenTagManagement();
                  }}
                >
                  <TagIcon className="h-3.25 w-3.25 shrink-0 text-indigo-500" />
                  <span className="text-indigo-600">태그 관리 화면 열기 →</span>
                </button>
              </div>
            </div>

            {otherLines.length > 0 ? (
              <div
                ref={moveSubPopoverRef}
                id={moveSubMenuId}
                {...popoverAutoAttr}
                className="kb-menu-popover kb-submenu-popover"
              >
                <div
                  ref={moveSubGroupRef}
                  {...focusGroupAttr}
                  role={menuRole}
                  aria-labelledby={moveSubTriggerId}
                  onKeyDown={(e) =>
                    handleGroupKeyDown(e, moveSubGroupRef.current, {
                      popover: moveSubPopoverRef.current,
                      parentTrigger: moveSubTriggerRef.current,
                    })
                  }
                  className="kb-menu-group"
                >
                  {otherLines.map((targetLine) => (
                    <button
                      key={targetLine.id}
                      type="button"
                      role={itemRole}
                      onPointerMove={(e) =>
                        handlePlainItemPointerMove(e, false)
                      }
                      onClick={() => {
                        closeAllMenus(false);
                        onMoveCardToLine(card.id, targetLine.id);
                      }}
                    >
                      <ArrowRightLeft className="h-3.25 w-3.25 shrink-0 text-slate-400" />
                      <span className="truncate">{targetLine.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
});
