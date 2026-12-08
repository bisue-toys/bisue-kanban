import { useId } from 'react';

export interface SwitchToggleProps {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (nextChecked: boolean) => void;
}

export function SwitchToggle({ label, checked, onChange }: SwitchToggleProps) {
  const id = useId();
  const nativeSwitchAttr = { switch: '' } as Record<string, string>;

  return (
    <label
      htmlFor={id}
      className={`inline-flex h-8.5 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold shadow-2xs transition-colors select-none ${
        checked
          ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
      }`}
    >
      <span>{label}</span>
      <span className="relative inline-flex h-4.5 w-8 shrink-0 items-center">
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-checked={checked}
          {...nativeSwitchAttr}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className={`h-4.5 w-8 rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-600 ${
            checked ? 'bg-indigo-600' : 'bg-slate-300'
          }`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-0.5 h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-3.5' : 'translate-x-0'
          }`}
        />
      </span>
    </label>
  );
}
