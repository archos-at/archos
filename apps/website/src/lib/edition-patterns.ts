const PATTERNS: Record<string, { size: number; lines: string }> = {
  '2015-03': { size: 7, lines: 'M0 0L7 7M7 0L0 7' },
  '2019-04': { size: 7, lines: 'M-1 1L1 -1M0 7L7 0M6 8L8 6' },
  '2023-05': { size: 3, lines: 'M0 1.5H3' },
}

export const editionFill = (id: string, edition: string): string | undefined => (edition in PATTERNS ? `url(#${id}-${edition})` : undefined)

export const editionPatterns = (id: string): string =>
  Object.entries(PATTERNS)
    .map(([edition, { size, lines }]) =>
      `<pattern id="${id}-${edition}" width="${size}" height="${size}" patternUnits="userSpaceOnUse"><rect class="edition-paper" width="${size}" height="${size}"/><path class="edition-ink" d="${lines}"/></pattern>`)
    .join('')
