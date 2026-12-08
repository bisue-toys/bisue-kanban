import { useEffect, useRef, useState } from 'react';

export interface InlineTextInputProps {
  readonly initialValue?: string;
  readonly placeholder?: string;
  readonly onSave: (value: string) => void;
  readonly onCancel: () => void;
  readonly saveOnBlurWhenFilled?: boolean;
  readonly restoreInitialWhenEmpty?: boolean;
  readonly className?: string;
}

export function InlineTextInput({
  initialValue = '',
  placeholder = '',
  onSave,
  onCancel,
  saveOnBlurWhenFilled = true,
  restoreInitialWhenEmpty = false,
  className = '',
}: InlineTextInputProps) {
  const [text, setText] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const finishedRef = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const commit = (raw: string) => {
    if (finishedRef.current) return;
    finishedRef.current = true;

    const trimmed = raw.trim();
    if (!trimmed) {
      if (restoreInitialWhenEmpty && initialValue.trim()) {
        onSave(initialValue.trim());
      } else {
        onCancel();
      }
      return;
    }
    onSave(trimmed);
  };

  return (
    <input
      ref={inputRef}
      type="text"
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          commit(text);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finishedRef.current = true;
          onCancel();
        }
      }}
      onBlur={() => {
        if (finishedRef.current) return;
        const trimmed = text.trim();
        if (trimmed && saveOnBlurWhenFilled) {
          commit(trimmed);
        } else if (!trimmed && restoreInitialWhenEmpty && initialValue.trim()) {
          commit(initialValue);
        } else {
          finishedRef.current = true;
          onCancel();
        }
      }}
      className={`w-full rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 shadow-2xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${className}`}
    />
  );
}
