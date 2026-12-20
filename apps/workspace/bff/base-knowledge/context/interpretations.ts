export interface DatedEditionRef {
  id: string
  workId: string
  day: string | null
}

export interface CommentaryEditionRef extends DatedEditionRef {
  interpretsWorkId: string
}

function newest<T extends DatedEditionRef>(rows: readonly T[]): T | null {
  return rows.reduce<T | null>((best, row) => (!best || (row.day ?? '') > (best.day ?? '') ? row : best), null)
}

export function interpretedEditions(
  commentaries: readonly CommentaryEditionRef[],
  editions: readonly DatedEditionRef[],
): Map<string, string> {
  const dated = Map.groupBy(
    editions.filter((edition) => edition.day !== null),
    (edition) => edition.workId,
  )
  const written = new Map<string, { interpreted: string; rows: CommentaryEditionRef[] }>()
  for (const commentary of commentaries) {
    const day = commentary.day
    if (day === null) continue
    const current = newest((dated.get(commentary.interpretsWorkId) ?? []).filter((edition) => (edition.day ?? '') <= day))
    if (!current) continue
    const key = `${commentary.workId}|${current.id}`
    const entry = written.get(key) ?? { interpreted: current.id, rows: [] }
    entry.rows.push(commentary)
    written.set(key, entry)
  }
  const found = new Map<string, string>()
  for (const { interpreted, rows } of written.values()) {
    const chosen = newest(rows)
    if (chosen) found.set(chosen.id, interpreted)
  }
  return found
}
