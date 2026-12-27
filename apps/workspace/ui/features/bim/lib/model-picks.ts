export const NO_PICKS: ReadonlySet<number> = new Set()

export interface PickStep {
  picks: ReadonlySet<number>
  /** The component that is selected afterwards; null when nothing is. */
  selected: number | null
}

/** A shift-click on `id`: it joins the picks, starting from the selected component, or leaves them; one pick left is a plain selection. */
export function togglePick(picks: ReadonlySet<number>, selected: number | null, id: number): PickStep {
  const next = new Set(picks.size > 0 ? picks : selected !== null ? [selected] : [])
  const removed = next.delete(id)
  if (!removed) next.add(id)
  if (next.size <= 1) return { picks: NO_PICKS, selected: next.size === 1 ? [...next][0] : null }
  const keep = removed ? (selected !== null && selected !== id ? selected : [...next].at(-1)!) : id
  return { picks: next, selected: keep }
}

/** A marquee's components join the picks, starting from the selected component; the selected one stays selected. */
export function gatherPicks(picks: ReadonlySet<number>, selected: number | null, ids: readonly number[]): PickStep {
  const next = new Set([...(picks.size > 0 ? picks : selected !== null ? [selected] : []), ...ids])
  if (next.size <= 1) return { picks: NO_PICKS, selected: next.size === 1 ? [...next][0] : null }
  return { picks: next, selected: selected ?? ids[0] ?? null }
}
