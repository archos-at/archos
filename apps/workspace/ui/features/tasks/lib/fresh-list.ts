interface Named {
  id: string
}

/** A list read before a change on this side must not undo it: what changed meanwhile stays as shown. */
export function freshList<T extends Named>(shown: readonly T[], read: readonly T[], changedMeanwhile: (id: string) => boolean): T[] {
  const kept = new Map(shown.filter(({ id }) => changedMeanwhile(id)).map((row) => [row.id, row]))
  const known = new Set(read.map(({ id }) => id))
  return [...[...kept.values()].filter(({ id }) => !known.has(id)), ...read.map((row) => kept.get(row.id) ?? row)]
}
