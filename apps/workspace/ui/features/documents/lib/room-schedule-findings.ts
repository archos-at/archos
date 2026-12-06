import type {
  ComparedRoom,
  PlanRoom,
  RoomScheduleComparison,
  ScheduleRow,
  UnreadReason,
} from '@/lib/documents/room-schedule-compare-wire'

type Translate = (key: string, values?: Record<string, string | number>) => string

export const GROUPS = ['differs', 'undecided', 'only_in_plan', 'only_in_schedule', 'matches'] as const
export type FindingGroup = (typeof GROUPS)[number]

export interface Finding {
  key: string
  group: FindingGroup
  number: string | null
  name: string | null
  plan: PlanRoom | null
  row: ScheduleRow | null
  compared: ComparedRoom | null
  rows: readonly ScheduleRow[]
}

export function differenceNumbers(items: readonly Finding[]): ReadonlyMap<string, number> {
  const numbered = new Map<string, number>()
  for (const group of GROUPS) {
    if (group === 'matches') continue
    for (const item of items) if (item.group === group && item.plan) numbered.set(item.key, numbered.size + 1)
  }
  return numbered
}

export function formatArea(locale: string, area: number): string {
  return `${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(area)} m²`
}

export function formatDifference(locale: string, difference: number): string {
  const sign = difference > 0 ? '+' : difference < 0 ? '−' : '±'
  return `${sign}${formatArea(locale, Math.abs(difference))}`
}

const placeKey = (plan: PlanRoom): string => `${plan.source}:${plan.page}:${plan.box.join(',')}`

const rowKey = (row: ScheduleRow): string => `${row.sheet ?? ''}:${row.page ?? ''}:${row.row}`

const fromCompared = (room: ComparedRoom): Finding => ({
  key: `room:${rowKey(room.row)}`,
  group: room.status,
  number: room.row.number ?? room.plan.number,
  name: room.row.name ?? room.plan.name,
  plan: room.plan,
  row: room.row,
  compared: room,
  rows: [room.row],
})

export function findings(result: RoomScheduleComparison): Finding[] {
  const ambiguous: Finding[] = result.ambiguous.map((item) => ({
    key: `twice:${item.number}`,
    group: 'undecided',
    number: item.number,
    name: item.rows[0]?.name ?? item.plan[0]?.name ?? null,
    plan: item.plan[0] ?? null,
    row: null,
    compared: null,
    rows: item.rows,
  }))
  const planOnly: Finding[] = result.only_in_plan.map((plan) => ({
    key: `plan:${placeKey(plan)}`,
    group: 'only_in_plan',
    number: plan.number,
    name: plan.name,
    plan,
    row: null,
    compared: null,
    rows: [],
  }))
  const listOnly: Finding[] = result.only_in_schedule.map((row) => ({
    key: `row:${rowKey(row)}`,
    group: 'only_in_schedule',
    number: row.number,
    name: row.name,
    plan: null,
    row,
    compared: null,
    rows: [row],
  }))
  return [...result.rooms.map(fromCompared), ...ambiguous, ...planOnly, ...listOnly]
}

export function rowPlace(t: Translate, row: ScheduleRow): string {
  if (row.sheet) return t('room.sheetRow', { sheet: row.sheet, row: row.row })
  if (row.page) return t('room.pageRow', { page: row.page, row: row.row })
  return t('room.row', { row: row.row })
}

const shown = (value: string | null): string => value ?? '—'

export function deviations(t: Translate, locale: string, room: ComparedRoom): string[] {
  const { plan, row, checks } = room
  const lines: string[] = []
  if (checks.number === 'differs') lines.push(t('finding.number', { plan: shown(plan.number), schedule: shown(row.number) }))
  if (checks.name === 'differs') lines.push(t('finding.name', { plan: shown(plan.name), schedule: shown(row.name) }))
  if (checks.area === 'differs' && plan.area !== null && row.area !== null) {
    lines.push(t('finding.area', { plan: formatArea(locale, plan.area), schedule: formatArea(locale, row.area) }))
  }
  if (checks.area === 'differs' && plan.area === null && plan.measured && row.area !== null) {
    lines.push(t('finding.areaMeasured', { plan: measuredArea(locale, plan.measured), schedule: formatArea(locale, row.area) }))
  }
  if (checks.finish === 'differs') lines.push(t('finding.finish', { plan: shown(plan.finish), schedule: shown(row.finish) }))
  return lines
}

type Measured = NonNullable<PlanRoom['measured']>

export function measuredArea(locale: string, measured: Measured): string {
  const tolerance = Math.max(measured.value - measured.low, measured.high - measured.value)
  return `${formatArea(locale, measured.value)} ± ${formatArea(locale, tolerance)}`
}

function measuredNote(t: Translate, locale: string, room: ComparedRoom, measured: Measured): string | null {
  const values = { area: measuredArea(locale, measured) }
  if (room.checks.area === 'undecided') return t('room.areaMeasuredEstimated', values)
  return room.checks.area === 'matches' ? t('room.areaMeasuredKept', values) : null
}

export function areaNote(t: Translate, locale: string, room: ComparedRoom): string | null {
  const { measured } = room.plan
  if (room.plan.area === null && measured && room.row.area !== null) return measuredNote(t, locale, room, measured)
  if (room.checks.area === 'undecided') return t(room.plan.area === null ? 'room.areaNotPrinted' : 'room.areaEmpty')
  if (room.checks.area === 'matches' && room.area_difference !== null && room.area_difference !== 0) {
    return t('room.areaKept', { difference: formatDifference(locale, room.area_difference) })
  }
  return null
}

export function markBasis(t: Translate, scheduleName: string, row: ScheduleRow): string {
  return t('finding.basis', { name: scheduleName, place: rowPlace(t, row) }).slice(0, 300)
}

export function unreadLine(
  t: Translate,
  entry: { source: string; page: number | null; reason: UnreadReason },
  documents: Record<string, string>
): string {
  const reason = t(`unread.${entry.reason}`, { page: entry.page ?? 1 })
  return t('unread.file', { name: documents[entry.source] ?? '—', reason })
}

export function markableOn(documentId: string, items: readonly Finding[]): Finding[] {
  return items.filter((item) => item.group === 'differs' && item.compared && item.plan?.source === documentId)
}
