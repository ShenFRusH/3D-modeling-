import { useEffect, useRef, useState } from 'react';

interface EditableNumberProps {
  value: number;
  min?: number;
  max?: number;
  minAbs?: number;
  decimals?: number;
  suffix?: string;
  ariaLabel: string;
  testId?: string;
  className?: string;
  inputClassName?: string;
  onCommit: (nextValue: number) => void;
}

/**
 * Click-once inline numeric field:
 * - Single click opens a focused decimal text input prefilled with the current value
 * - Supports both '.' and ',' decimal separators
 * - Commits on Enter or blur; cancels cleanly on Escape
 * - Enforces optional [min, max] bounds and minAbs magnitude (e.g. 0.001)
 */
export function EditableNumber({
  value,
  min,
  max,
  minAbs,
  decimals = 2,
  suffix = '',
  ariaLabel,
  testId,
  className = '',
  inputClassName = '',
  onCommit,
}: EditableNumberProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);

  const formatDisplay = (n: number): string => {
    const rounded = Number(n.toFixed(decimals));
    if (Math.abs(rounded) < 1e-6) {
      return (0).toFixed(decimals);
    }
    if (decimals >= 3) {
      // Show up to 3 decimals without hiding precision like 0.001, trim excess only after 2 decimals
      const s = n.toFixed(decimals);
      return s.endsWith('0') && s.includes('.') ? s.replace(/(\.\d{2,}?)0+$/, '$1') : s;
    }
    return n.toFixed(decimals);
  };

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const startEditing = () => {
    cancelledRef.current = false;
    setDraft(String(Number(value.toFixed(Math.max(decimals, 3)))));
    setEditing(true);
  };

  const commitDraft = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      setEditing(false);
      return;
    }

    const normalized = draft.trim().replace(',', '.');
    const parsed = Number(normalized);
    setEditing(false);

    if (!Number.isFinite(parsed) || normalized === '' || normalized === '-' || normalized === '.') {
      return;
    }

    let next = parsed;
    if (minAbs !== undefined && Math.abs(next) < minAbs) {
      next = next < 0 ? -minAbs : minAbs;
    }
    if (min !== undefined && next < min) next = min;
    if (max !== undefined && next > max) next = max;

    onCommit(next);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        data-testid={testId ? `${testId}-input` : undefined}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            commitDraft();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancelledRef.current = true;
            setEditing(false);
          }
        }}
        className={`font-mono-tabular rounded border border-[#e07b39] bg-[#121418] px-1 py-0.5 text-right text-[11px] font-medium text-white outline-none ${inputClassName || 'w-14'}`}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        startEditing();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      title="Нажмите, чтобы ввести значение вручную"
      aria-label={ariaLabel}
      data-testid={testId}
      className={`font-mono-tabular cursor-text rounded border border-transparent px-1 py-0.5 text-right transition-colors hover:border-white/20 hover:bg-white/10 focus-visible:border-[#e07b39] focus-visible:outline-none ${className}`}
    >
      {formatDisplay(value)}
      {suffix}
    </button>
  );
}
