export interface NotebookColorSwatch {
  label: string;
  hex: string;
}

export const NOTEBOOK_COLOR_PALETTE: readonly NotebookColorSwatch[] = [
  { label: 'Terracotta', hex: '#D97757' },
  { label: 'Cobalt', hex: '#3B6FD8' },
  { label: 'Forest', hex: '#2E8B57' },
  { label: 'Ochre', hex: '#C98A2B' },
  { label: 'Plum', hex: '#8E5279' },
  { label: 'Crimson', hex: '#C84B4B' },
  { label: 'Slate', hex: '#52606D' },
  { label: 'Teal', hex: '#2A7B88' },
];

/**
 * Picks a distinct colour from the palette that isn't already used by active notebooks,
 * falling back to cycling by count when all palette colours are in use.
 */
export function pickDistinctNotebookColor(
  existingNotebooks: ReadonlyArray<{ coverColor?: string; deleted?: boolean }>,
): string {
  const active = existingNotebooks.filter((n) => !n.deleted);
  const used = new Set(active.map((n) => (n.coverColor ?? '').toLowerCase()));
  const unused = NOTEBOOK_COLOR_PALETTE.find((sw) => !used.has(sw.hex.toLowerCase()));
  if (unused) return unused.hex;
  return NOTEBOOK_COLOR_PALETTE[active.length % NOTEBOOK_COLOR_PALETTE.length].hex;
}
