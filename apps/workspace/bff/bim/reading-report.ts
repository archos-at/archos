import { bothEnds, hasElements, storeysOf } from './reading-summary'
import type { BimReadingGroup, BimSubjectReadings } from './reading-types'

const VISIBLE_VALUES = 24

function groupLine(group: BimReadingGroup): string {
  const storeys = storeysOf(group)
  return `  - ${group.total} × ${group.reading}${storeys ? ` [${storeys}]` : ''}`
}

/** Values only: which requirement applies and whether it is met is for whoever reads the law beside them. */
export function renderBimReadings(subjects: readonly BimSubjectReadings[]): string {
  const lines = subjects.flatMap((subject) => {
    if (!hasElements(subject)) return [`${subject.titleDe}: keine betroffenen Bauteile im Modell`]
    const { low, between, high } = bothEnds(subject.readings, VISIBLE_VALUES)
    return [
      `${subject.titleDe}: ${subject.read} mit Wert, ${subject.unread} ohne Wert im Modell`,
      ...low.map(groupLine),
      ...(between > 0 ? [`  … ${between} weitere Werte dazwischen`] : []),
      ...high.map(groupLine),
      ...subject.missing.map(({ path, elements }) => `  - ${elements} × ohne ${path}`),
    ]
  })
  return [
    ...lines,
    'Das sind die im Modell hinterlegten Werte, kein Urteil. Welche Anforderung gilt und ob sie erfüllt ist, entscheidet sich am Text der geltenden Vorschrift.',
  ].join('\n')
}
