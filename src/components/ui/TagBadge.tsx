import { X } from 'lucide-react';
import { computeTagBadgePalette } from '../../domain/tagRules';
import type { Tag } from '../../domain/types';

export interface TagBadgeProps {
  readonly tag: Pick<Tag, 'name' | 'color'>;
  readonly showDot?: boolean;
  readonly onRemove?: () => void;
}

export function TagBadge({ tag, showDot = false, onRemove }: TagBadgeProps) {
  const palette = computeTagBadgePalette(tag.color);

  return (
    <span
      style={{
        backgroundColor: palette.backgroundColor,
        borderColor: palette.borderColor,
        color: palette.textColor,
      }}
      className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] leading-4 font-semibold"
    >
      {showDot ? (
        <span
          style={{ backgroundColor: palette.dotColor }}
          className="h-1.5 w-1.5 shrink-0 rounded-full"
        />
      ) : null}
      <span className="truncate max-w-36">{tag.name}</span>
      {onRemove ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`${tag.name} 태그 해제`}
          className="ml-0.5 inline-flex items-center justify-center rounded-xs opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </span>
  );
}
