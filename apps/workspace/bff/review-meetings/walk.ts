import type { MeetingPersonView, WalkSheet } from './wire'

const isGuest = (personId: string | null | undefined): boolean => Boolean(personId?.startsWith('guest_'))

export function isOfficeOnly(item: {
  sharedWith?: readonly string[] | null
  createdBy?: string | null
  assigneeUserId?: string | null
}): boolean {
  return (item.sharedWith ?? []).length === 0 && !isGuest(item.createdBy) && !isGuest(item.assigneeUserId)
}

export const hidesOfficeOnly = (people: readonly Pick<MeetingPersonView, 'external' | 'present'>[]): boolean =>
  people.some((person) => person.external && person.present)

export interface WalkAt {
  documentId: string
  annotationId: string | null
}

export interface WalkTarget {
  documentId: string
  annotationId: string
}

export interface Walk {
  hiding: boolean
  position: number | null
  total: number
  skippedSoFar: number
  onThisSheet: number
  previous: WalkTarget | null
  next: WalkTarget | null
  nextSheet: (WalkTarget & { name: string; title: string }) | null
}

export function walkOf(sheets: readonly WalkSheet[], at: WalkAt, hiding: boolean): Walk {
  const sheetIndex = sheets.findIndex((sheet) => sheet.documentId === at.documentId)
  const ordered = sheets.map((sheet) => ({ ...sheet, items: [...sheet.items].sort((a, b) => a.number - b.number) }))
  const shown = ordered.flatMap((sheet, index) =>
    sheet.items.filter((item) => !hiding || !item.officeOnly).map((item) => ({ ...item, documentId: sheet.documentId, sheet: index }))
  )
  const current = at.annotationId ? shown.findIndex((item) => item.annotationId === at.annotationId) : -1
  const currentNumber = at.annotationId
    ? (ordered[sheetIndex]?.items.find((item) => item.annotationId === at.annotationId)?.number ?? null)
    : null
  const before = (item: { sheet: number; number: number }) =>
    item.sheet < sheetIndex || (item.sheet === sheetIndex && currentNumber !== null && item.number < currentNumber)
  const after = (item: { sheet: number; number: number }) =>
    item.sheet > sheetIndex || (item.sheet === sheetIndex && currentNumber !== null && item.number > currentNumber)
  const skippedSoFar = hiding
    ? ordered.reduce(
        (sum, sheet, index) => sum + sheet.items.filter((item) => item.officeOnly && before({ sheet: index, number: item.number })).length,
        0
      )
    : 0
  const target = (item: (typeof shown)[number] | undefined): WalkTarget | null =>
    item ? { documentId: item.documentId, annotationId: item.annotationId } : null
  const previous = current > 0 ? shown[current - 1] : current === -1 ? shown.filter(before).at(-1) : undefined
  const next = current >= 0 ? shown[current + 1] : shown.find((item) => after(item) || (currentNumber === null && item.sheet === sheetIndex))
  const following = shown.find((item) => item.sheet > sheetIndex)
  return {
    hiding,
    position: current >= 0 ? current + 1 : null,
    total: shown.length,
    skippedSoFar,
    onThisSheet: hiding ? (ordered[sheetIndex]?.items.filter((item) => item.officeOnly).length ?? 0) : 0,
    previous: target(previous),
    next: target(next),
    nextSheet: following
      ? { documentId: following.documentId, annotationId: following.annotationId, name: ordered[following.sheet].name, title: following.title }
      : null,
  }
}
