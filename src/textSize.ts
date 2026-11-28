import type { CSSProperties } from 'react';

// Small / Medium / Large text for each text part of an item. Medium is the
// default and is never stored, so items saved before this look the same.
export type TextSize = 's' | 'm' | 'l';
export type TextSizes = Partial<Record<string, TextSize>>;

export const TEXT_SIZE_SCALE: Record<TextSize, number> = { s: 0.85, m: 1, l: 1.25 };

// CSS variables (`--ts-<part>`) set on the item's content box. The stylesheet
// multiplies each part's normal size by its variable, falling back to 1.
export function textSizeVars(data: { textSizes?: TextSizes }): CSSProperties | undefined {
  const sizes = data.textSizes;
  if (!sizes) return undefined;
  const vars: Record<string, number> = {};
  for (const [part, size] of Object.entries(sizes)) {
    if (size && size !== 'm' && TEXT_SIZE_SCALE[size]) vars['--ts-' + part] = TEXT_SIZE_SCALE[size];
  }
  return Object.keys(vars).length ? (vars as CSSProperties) : undefined;
}

export function withTextSize(sizes: TextSizes | undefined, part: string, size: TextSize): TextSizes | undefined {
  const next: TextSizes = { ...(sizes || {}) };
  if (size === 'm') delete next[part];
  else next[part] = size;
  return Object.keys(next).length ? next : undefined;
}
