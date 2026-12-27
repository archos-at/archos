import type { RevisionBrought, RevisionItem } from './sheet-revisions-wire'

export interface RevisionSpan {
  id: string
  number: number
  from: Date
  /** When the next revision replaced it; null while it is current. */
  until: Date | null
}

export interface ItemFacts {
  id: string
  number: number
  kind: string
  status: string
  versionId: string | null
  createdAt: Date
  closedAt: Date | null
  doneAt: Date | null
}

export interface ChangeCount {
  versionId: string
  changes: number
}

const CLOSED = new Set(['resolved', 'dismissed'])

interface Issued {
  createdAt: Date
  publishedAt: Date | null
}

export const issuedAt = ({ publishedAt, createdAt }: Issued): Date => publishedAt ?? createdAt

export function revisionSpans(revisions: readonly (Issued & { id: string; versionNumber: number })[]): RevisionSpan[] {
  const ordered = [...revisions].sort((a, b) => issuedAt(a).getTime() - issuedAt(b).getTime() || a.versionNumber - b.versionNumber)
  return ordered.map((revision, index) => ({
    id: revision.id,
    number: revision.versionNumber,
    from: issuedAt(revision),
    until: index + 1 < ordered.length ? issuedAt(ordered[index + 1]) : null,
  }))
}

export function currentRevisionOf<Row extends { id: string; versionNumber: number; state: string }>(
  publishedVersionId: string | null,
  rows: readonly Row[]
): Row | null {
  const published = rows.find((row) => row.id === publishedVersionId)
  if (published) return published
  let newest: Row | null = null
  for (const row of rows) if (row.state === 'published' && (!newest || row.versionNumber > newest.versionNumber)) newest = row
  return newest
}

export function spanAt(spans: readonly RevisionSpan[], at: Date): RevisionSpan | null {
  let found: RevisionSpan | null = spans[0] ?? null
  for (const span of spans) if (span.from.getTime() <= at.getTime()) found = span
  return found
}

/** The revision an item belongs to: the one it was raised on, else the one current when it was raised. */
export function spanOfItem(spans: readonly RevisionSpan[], item: Pick<ItemFacts, 'versionId' | 'createdAt'>): RevisionSpan | null {
  return spans.find((span) => span.id === item.versionId) ?? spanAt(spans, item.createdAt)
}

const within = (span: RevisionSpan, at: Date) =>
  at.getTime() >= span.from.getTime() && (span.until === null || at.getTime() < span.until.getTime())

export function broughtBy(
  spans: readonly RevisionSpan[],
  items: readonly ItemFacts[],
  changes: readonly ChangeCount[]
): Map<string, RevisionBrought> {
  const brought = new Map(spans.map((span) => [span.id, { changes: 0, correctionsDone: 0 }]))
  for (const counted of changes) {
    const counts = brought.get(counted.versionId)
    if (counts) counts.changes += counted.changes
  }
  for (const item of items) {
    if (!item.doneAt) continue
    const doneAt = item.doneAt
    const span = spans.find((candidate) => within(candidate, doneAt))
    const counts = span ? brought.get(span.id) : undefined
    if (counts) counts.correctionsDone += 1
  }
  return brought
}

function closedBy(item: ItemFacts, cutoff: Date | null): boolean {
  if (!CLOSED.has(item.status) || !item.closedAt) return false
  return cutoff === null || item.closedAt.getTime() <= cutoff.getTime()
}

/** Items stand as of when the revision after it was replaced in turn ("closed in Revision 3" on Revision 2); null means now. */
export function asOfRevision(spans: readonly RevisionSpan[], span: RevisionSpan): Date | null {
  if (span.until === null) return null
  return spans.find((candidate) => candidate.number > span.number)?.until ?? null
}

export function itemsOfRevision(spans: readonly RevisionSpan[], items: readonly ItemFacts[], versionId: string): RevisionItem[] {
  const span = spans.find((candidate) => candidate.id === versionId)
  if (!span) return []
  const cutoff = asOfRevision(spans, span)
  return items
    .filter((item) => {
      const own = spanOfItem(spans, item)
      if (own?.id === span.id) return true
      if (!own || own.number > span.number) return false
      return !item.closedAt || !CLOSED.has(item.status) || item.closedAt.getTime() > span.from.getTime()
    })
    .map((item) => {
      const closed = closedBy(item, cutoff)
      return {
        annotationId: item.id,
        number: item.number,
        state: closed ? 'closed' : 'open',
        closedHow: closed ? (item.status as 'resolved' | 'dismissed') : null,
        closedInRevision: closed && item.closedAt ? (spanAt(spans, item.closedAt)?.number ?? null) : null,
      } satisfies RevisionItem
    })
    .sort((a, b) => a.number - b.number)
}
