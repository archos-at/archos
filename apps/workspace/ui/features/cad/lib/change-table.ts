import type { CadChangeRow } from '@/lib/cad/wire'

export type ChangeAction = CadChangeRow['action']

export interface ChangeGroup {
  key: string
  action: ChangeAction
  field: string | null
  rows: CadChangeRow[]
  /** The value every row ends on, when they share one. */
  shared: { value: unknown } | null
}

export type TableLine =
  | { kind: 'group'; key: string; group: ChangeGroup }
  | { kind: 'row'; key: string; row: CadChangeRow; group: ChangeGroup; position: number }

export interface ChangeSummary {
  rows: number
  elements: number
  deletes: number
  creates: number
}

const ACTION_ORDER: Record<ChangeAction, number> = { delete: 0, create: 1, set: 2, modify: 2 }

const byName = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })

function compareRows(a: CadChangeRow, b: CadChangeRow): number {
  const story = (a.story ?? Number.POSITIVE_INFINITY) - (b.story ?? Number.POSITIVE_INFINITY)
  if (story !== 0 && !Number.isNaN(story)) return story
  if (a.elementId === null || b.elementId === null)
    return Number(a.elementId === null) - Number(b.elementId === null)
  return byName.compare(a.elementId, b.elementId)
}

function sharedAfter(rows: readonly CadChangeRow[]): ChangeGroup['shared'] {
  const [first] = rows
  if (!first || rows.length < 2 || first.action === 'delete') return null
  const value = JSON.stringify(first.after ?? null)
  return rows.every((row) => JSON.stringify(row.after ?? null) === value)
    ? { value: first.after }
    : null
}

export function groupChanges(changes: readonly CadChangeRow[]): ChangeGroup[] {
  const groups = new Map<string, CadChangeRow[]>()
  for (const row of changes) {
    const kind = row.action === 'modify' ? 'set' : row.action
    const key = `${kind}:${row.field ?? ''}`
    const rows = groups.get(key)
    if (rows) rows.push(row)
    else groups.set(key, [row])
  }
  return [...groups]
    .map(([key, rows]) => ({
      key,
      action: rows[0].action,
      field: rows[0].field,
      rows: [...rows].sort(compareRows),
      shared: sharedAfter(rows),
    }))
    .sort((a, b) => ACTION_ORDER[a.action] - ACTION_ORDER[b.action])
}

export function tableLines(groups: readonly ChangeGroup[]): TableLine[] {
  let position = 0
  return groups.flatMap((group) => [
    { kind: 'group' as const, key: group.key, group },
    ...group.rows.map((row, index) => ({
      kind: 'row' as const,
      key: `${group.key}:${row.guid ?? 'new'}:${index}`,
      row,
      group,
      position: ++position,
    })),
  ])
}

export function summarize(changes: readonly CadChangeRow[]): ChangeSummary {
  const elements = new Set<string>()
  let unnamed = 0
  let deletes = 0
  let creates = 0
  for (const row of changes) {
    if (row.guid) elements.add(row.guid)
    else unnamed += 1
    if (row.action === 'delete') deletes += 1
    if (row.action === 'create') creates += 1
  }
  return { rows: changes.length, elements: elements.size + unnamed, deletes, creates }
}

export interface VisibleRange {
  first: number
  last: number
  offsets: readonly number[]
  height: number
}

export function visibleLines(
  heights: readonly number[],
  top: number,
  viewport: number,
  overscan = 6
): VisibleRange {
  const offsets: number[] = []
  let height = 0
  for (const each of heights) {
    offsets.push(height)
    height += each
  }
  let first = offsets.findIndex((offset, index) => offset + heights[index] > top)
  if (first === -1) first = Math.max(0, heights.length - 1)
  let last = first
  while (last + 1 < heights.length && offsets[last + 1] < top + viewport) last += 1
  return {
    first: Math.max(0, first - overscan),
    last: Math.min(heights.length - 1, last + overscan),
    offsets,
    height,
  }
}
