import type { BimSubjectReadings } from './reading-types'

export interface BimReadingSummary {
  subjects: number
  subjectsWithoutElements: number
  subjectsWithGaps: number
  elementsRead: number
  elementsUnread: number
}

export const hasGaps = (subject: BimSubjectReadings): boolean => subject.unread > 0

export const hasElements = (subject: BimSubjectReadings): boolean => subject.read + subject.unread > 0

export function summarizeReadings(subjects: readonly BimSubjectReadings[]): BimReadingSummary {
  return {
    subjects: subjects.length,
    subjectsWithoutElements: subjects.filter((subject) => !hasElements(subject)).length,
    subjectsWithGaps: subjects.filter(hasGaps).length,
    elementsRead: subjects.reduce((sum, { read }) => sum + read, 0),
    elementsUnread: subjects.reduce((sum, { unread }) => sum + unread, 0),
  }
}

export interface BimMissingTotal {
  path: string
  elements: number
  rules: string[]
}

export function missingPropertyShoppingList(subjects: readonly BimSubjectReadings[]): BimMissingTotal[] {
  const byPath = new Map<string, { elements: number; rules: Set<string> }>()
  for (const subject of subjects) {
    for (const entry of subject.missing) {
      const total = byPath.get(entry.path) ?? { elements: 0, rules: new Set<string>() }
      total.elements += entry.elements
      total.rules.add(subject.ruleId)
      byPath.set(entry.path, total)
    }
  }
  return [...byPath]
    .map(([path, total]) => ({ path, elements: total.elements, rules: [...total.rules].sort() }))
    .sort((a, b) => b.elements - a.elements || a.path.localeCompare(b.path))
}

const VISIBLE_STOREYS = 6

export function storeysOf(group: BimReadingGroup): string {
  const names = [...new Set(group.elements.flatMap(({ storeyName }) => (storeyName ? [storeyName] : [])))]
  const shown = names.slice(0, VISIBLE_STOREYS).join(', ')
  return names.length > VISIBLE_STOREYS ? `${shown} …` : shown
}
