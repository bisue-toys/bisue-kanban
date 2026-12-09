import type { Tag, TagScope } from './types';

export const PRESET_TAG_COLORS: readonly string[] = [
  '#2563EB',
  '#EF4444',
  '#16A34A',
  '#EA580C',
  '#7C3AED',
  '#0D9488',
  '#CA8A04',
  '#475569',
];

const HEX_SHORT_REGEX = /^#([0-9a-fA-F]{3})$/;
const HEX_FULL_REGEX = /^#([0-9a-fA-F]{6})$/;

export function normalizeHexColor(raw: string): string | null {
  const trimmed = raw.trim();
  const fullMatch = HEX_FULL_REGEX.exec(trimmed);
  if (fullMatch && fullMatch[1]) {
    return `#${fullMatch[1].toUpperCase()}`;
  }
  const shortMatch = HEX_SHORT_REGEX.exec(trimmed);
  if (shortMatch && shortMatch[1]) {
    const [r, g, b] = shortMatch[1].toUpperCase().split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function hexToRgb(hex: string): RgbColor {
  const normalized = normalizeHexColor(hex) ?? '#4F46E5';
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  return { r, g, b };
}

function channelToLinear(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function getRgbLuminance({ r, g, b }: RgbColor): number {
  return (
    0.2126 * channelToLinear(r) +
    0.7152 * channelToLinear(g) +
    0.0722 * channelToLinear(b)
  );
}

export function getRelativeLuminance(hex: string): number {
  return getRgbLuminance(hexToRgb(hex));
}

function mixRgbStruct(a: RgbColor, b: RgbColor, weightA: number): RgbColor {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return {
    r: clamp(a.r * weightA + b.r * (1 - weightA)),
    g: clamp(a.g * weightA + b.g * (1 - weightA)),
    b: clamp(a.b * weightA + b.b * (1 - weightA)),
  };
}

function formatRgb({ r, g, b }: RgbColor): string {
  return `rgb(${r}, ${g}, ${b})`;
}

function mixRgb(a: RgbColor, b: RgbColor, weightA: number): string {
  return formatRgb(mixRgbStruct(a, b, weightA));
}

export function getWcagContrastRatioFromLuminance(
  lumA: number,
  lumB: number,
): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface TagBadgePalette {
  readonly backgroundColor: string;
  readonly borderColor: string;
  readonly textColor: string;
  readonly dotColor: string;
}

/**
 * Computes an accessible soft-tinted tag badge palette that preserves
 * WCAG >= 4.5:1 text contrast even when very bright (#FFFF00, #FFFFFF)
 * custom HEX colors are chosen.
 */
export function computeTagBadgePalette(hexColor: string): TagBadgePalette {
  const validHex = normalizeHexColor(hexColor) ?? '#4F46E5';
  const base = hexToRgb(validHex);
  const luminance = getRgbLuminance(base);
  const white: RgbColor = { r: 255, g: 255, b: 255 };
  const slate900: RgbColor = { r: 15, g: 23, b: 42 };

  const bgWeight = luminance > 0.65 ? 0.28 : luminance > 0.32 ? 0.16 : 0.12;
  const bgRgb = mixRgbStruct(base, white, bgWeight);
  const bgLuminance = getRgbLuminance(bgRgb);

  let textWeight = luminance > 0.65 ? 0.18 : luminance > 0.32 ? 0.42 : 0.62;
  let textRgb = mixRgbStruct(base, slate900, textWeight);
  while (
    textWeight > 0 &&
    getWcagContrastRatioFromLuminance(bgLuminance, getRgbLuminance(textRgb)) <
      4.6
  ) {
    textWeight = Math.max(0, textWeight - 0.08);
    textRgb = mixRgbStruct(base, slate900, textWeight);
  }

  if (luminance > 0.65) {
    return {
      backgroundColor: formatRgb(bgRgb),
      borderColor: mixRgb(base, slate900, 0.55),
      textColor: formatRgb(textRgb),
      dotColor: mixRgb(base, slate900, 0.65),
    };
  }

  if (luminance > 0.32) {
    return {
      backgroundColor: formatRgb(bgRgb),
      borderColor: mixRgb(base, white, 0.36),
      textColor: formatRgb(textRgb),
      dotColor: validHex,
    };
  }

  return {
    backgroundColor: formatRgb(bgRgb),
    borderColor: mixRgb(base, white, 0.28),
    textColor: formatRgb(textRgb),
    dotColor: validHex,
  };
}

export function isTagApplicableToBoard(
  tag: Tag,
  workspaceId: string,
  boardId: string,
): boolean {
  switch (tag.scope.type) {
    case 'global':
      return true;
    case 'workspace':
      return tag.scope.workspaceId === workspaceId;
    case 'board':
      return (
        tag.scope.workspaceId === workspaceId && tag.scope.boardId === boardId
      );
  }
}

export function getAvailableTagsForBoard(
  tags: readonly Tag[],
  workspaceId: string,
  boardId: string,
): Tag[] {
  return tags.filter((tag) => isTagApplicableToBoard(tag, workspaceId, boardId));
}

export function doTagScopesOverlap(a: TagScope, b: TagScope): boolean {
  if (a.type === 'global' || b.type === 'global') {
    return true;
  }
  if (a.type === 'workspace' && b.type === 'workspace') {
    return a.workspaceId === b.workspaceId;
  }
  if (a.type === 'workspace' && b.type === 'board') {
    return a.workspaceId === b.workspaceId;
  }
  if (a.type === 'board' && b.type === 'workspace') {
    return a.workspaceId === b.workspaceId;
  }
  if (a.type === 'board' && b.type === 'board') {
    return a.boardId === b.boardId;
  }
  return false;
}

export function normalizeTagNameKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

export function hasDuplicateTagNameInOverlappingScope(
  tags: readonly Tag[],
  candidateName: string,
  candidateScope: TagScope,
  excludeTagId?: string,
): boolean {
  const targetKey = normalizeTagNameKey(candidateName);
  if (!targetKey) return false;

  return tags.some((existing) => {
    if (excludeTagId && existing.id === excludeTagId) return false;
    if (normalizeTagNameKey(existing.name) !== targetKey) return false;
    return doTagScopesOverlap(existing.scope, candidateScope);
  });
}
