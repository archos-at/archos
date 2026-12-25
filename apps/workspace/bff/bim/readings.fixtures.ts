import { readBimSubjects } from './readings'
import type { BimReadingFacts, BimSubjectReadings } from './reading-types'
import type { BimElement } from './types'

export function element(overrides: Partial<BimElement> & Pick<BimElement, 'ifcType'>): BimElement {
  return {
    globalId: `g-${overrides.name ?? overrides.ifcType}`,
    expressId: 1,
    name: null,
    description: null,
    predefinedType: null,
    objectType: null,
    tag: null,
    typeName: null,
    containerKind: 'storey',
    containerGlobalId: null,
    containerName: 'Erdgeschoss',
    storeyGlobalId: 's-eg',
    storeyName: 'Erdgeschoss',
    materials: [],
    classifications: [],
    properties: {},
    quantities: {},
    ...overrides,
  }
}

export const STOREYS = [
  { name: 'Keller', elevation: -2.8 },
  { name: 'Erdgeschoss', elevation: 0 },
  { name: 'Obergeschoss', elevation: 3 },
]

export function subjectOf(results: readonly BimSubjectReadings[], id: string): BimSubjectReadings {
  const found = results.find((result) => result.ruleId === id)
  if (!found) throw new Error(`no such subject: ${id}`)
  return found
}

export const readSubject = (id: string, elements: readonly BimElement[], facts: BimReadingFacts = {}): BimSubjectReadings =>
  subjectOf(readBimSubjects(elements, facts), id)
