import { useEffect, useRef, useState } from 'react';

export interface InlineTextInputProps {
  readonly initialValue?: string;
  readonly placeholder?: string;
  readonly ariaLabel?: string;
  readonly onSave: (value: string) => void;
  readonly onCancel: () => void;
  readonly saveOnBlurWhenFilled?: boolean;
  readonly restoreInitialWhenEmpty?: boolean;
  readonly className?: string;
}

export function InlineTextInput({
  initialValue = '',
  placeholder = '',
  ariaLabel,
  onSave,
  onCancel,
  saveOnBlurWhenFilled = true,
  restoreInitialWhenEmpty = false,
  className = '',
}: InlineTextInputProps) {
  const [text, setText] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const finishedRef = useRef(false);
  const previousFocusedRef = useRef<HTMLElement | null>(null);
  const hostParentRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    previousFocusedRef.current =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
        ? active
        : null;
    hostParentRef.current =
      inputRef.current?.parentElement?.parentElement ?? null;

    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const scheduleKeyboardFocusRecovery = () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    const prevEl = previousFocusedRef.current;
    const hostEl = hostParentRef.current;

    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        active !== document.documentElement &&
        active.isConnected
      ) {
        return;
      }

      if (
        prevEl &&
        prevEl !== inputRef.current &&
        prevEl !== document.body &&
        prevEl !== document.documentElement &&
        prevEl.isConnected &&
        !prevEl.closest('[inert]')
      ) {
        prevEl.focus();
        return;
      }

      if (hostEl && hostEl.isConnected && !hostEl.closest('[inert]')) {
        const replacementFocusable = hostEl.querySelector<HTMLElement>(
          'button:not(:disabled), [tabindex="0"]',
        );
        if (replacementFocusable) {
          replacementFocusable.focus();
          return;
        }
      }

      document.querySelector<HTMLElement>('[data-view-heading="true"]')?.focus();
    });
  };

  const commit = (raw: string, viaKeyboard: boolean) => {
    if (finishedRef.current) return;
    finishedRef.current = true;

    const trimmed = raw.trim();
    if (!trimmed) {
      if (restoreInitialWhenEmpty && initialValue.trim()) {
        onSave(initialValue.trim());
      } else {
        onCancel();
      }
    } else {
      onSave(trimmed);
    }

    if (viaKeyboard) {
      scheduleKeyboardFocusRecovery();
    }
  };

  return (
    <input
      ref={inputRef}
      type="text"
      value={text}
      aria-label={ariaLabel ?? (placeholder || '텍스트 입력')}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          commit(text, true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finishedRef.current = true;
          onCancel();
          scheduleKeyboardFocusRecovery();
        }
      }}
      onBlur={() => {
        if (finishedRef.current) return;
        const trimmed = text.trim();
        if (trimmed && saveOnBlurWhenFilled) {
          commit(trimmed, false);
        } else if (!trimmed && restoreInitialWhenEmpty && initialValue.trim()) {
          commit(initialValue, false);
        } else {
          finishedRef.current = true;
          onCancel();
        }
      }}
      className={`w-full rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 shadow-2xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${className}`}
    />
  );
}
