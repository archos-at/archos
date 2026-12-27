export type RefusalAnchor = string

export const GENERAL_ANCHOR = 'general'
export const README_ANCHOR = 'readme'
export const FILES_ANCHOR = 'files'

/** The compiler names the slot first; the longest anchor that word starts with wins. */
export function anchorOf(problem: string, anchors: readonly string[]): RefusalAnchor {
  const head = problem.trim().split(/\s+/, 1)[0]?.replace(/:$/, '') ?? ''
  if (head === 'README.md') return README_ANCHOR
  if (head.startsWith('fonts/') || head.startsWith('assets/') || head.startsWith('templates/'))
    return FILES_ANCHOR
  const known = anchors
    .filter((anchor) => head === anchor || head.startsWith(`${anchor}.`))
    .sort((a, b) => b.length - a.length)[0]
  return known ?? GENERAL_ANCHOR
}

export function refusalsByAnchor(
  problems: readonly string[],
  anchors: readonly string[]
): Map<RefusalAnchor, string[]> {
  const placed = new Map<RefusalAnchor, string[]>()
  for (const problem of problems) {
    const anchor = anchorOf(problem, anchors)
    placed.set(anchor, [...(placed.get(anchor) ?? []), problem])
  }
  return placed
}
