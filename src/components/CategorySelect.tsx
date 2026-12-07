import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Tag } from 'lucide-react';

interface CategorySelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: string[];
  onChange: (category: string) => void;
  showTagIcon?: boolean;
  fullWidth?: boolean;
  align?: 'left' | 'right';
}

export const CategorySelect = memo(function CategorySelect({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  showTagIcon = false,
  fullWidth = false,
  align = 'left',
}: CategorySelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const normalizedOptions = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const option of [value, ...options]) {
      const trimmed = option.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      result.push(trimmed);
    }
    return result;
  }, [value, options]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const panelAlignmentClass =
    align === 'right' ? 'left-0 sm:left-auto sm:right-0' : 'left-0';

  return (
    <div
      ref={containerRef}
      className={`relative ${fullWidth ? 'w-full' : 'inline-block'}`}
    >
      <button
        id={id}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`inline-flex min-h-[38px] items-center justify-between gap-2 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs sm:text-sm font-medium text-ink-body hover:bg-surface-hover hover:text-ink focus:border-primary focus:outline-none transition-colors ${
          fullWidth ? 'w-full' : ''
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {showTagIcon && (
            <Tag className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{value}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-muted transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel ?? 'Kategoriler'}
          className={`absolute top-full mt-1.5 z-50 min-w-full w-56 max-w-[85vw] max-h-64 overflow-y-auto rounded-xl border border-line-strong bg-surface py-1.5 shadow-lg ${panelAlignmentClass}`}
        >
          {normalizedOptions.map((categoryOption) => {
            const isSelected = categoryOption === value;
            return (
              <button
                key={categoryOption}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(categoryOption);
                  setOpen(false);
                }}
                className={`flex w-full min-h-[38px] items-center justify-between gap-2.5 px-3.5 py-2 text-left text-xs sm:text-sm transition-colors ${
                  isSelected
                    ? 'bg-primary/10 font-semibold text-primary dark:text-accent'
                    : 'font-medium text-ink-body hover:bg-surface-hover hover:text-ink'
                }`}
              >
                <span className="truncate">{categoryOption}</span>
                {isSelected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});
