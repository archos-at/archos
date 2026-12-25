// @vitest-environment node
// @disk-inputs: tests/fixtures/bcf-2.1/markup.xsd
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateXML } from 'xmllint-wasm'
import { readBcf } from '@/lib/bcf/read'
import { readZipEntries } from '@/test-utils/read-zip'
import { minutesBcf } from './bcf'
import { ALL_CONTENTS, type MinutesContent, type MinutesItem } from './wire'

const item = (number: number, overrides: Partial<MinutesItem> = {}): MinutesItem => ({
  annotationId: `item-${number}`,
  number,
  kind: 'correction',
  title: 'Shaft & lining <Unit 2>',
  decision: 'recorded',
  decisionText: '40 × 60 cm applies.',
  actionBy: 'Anna Berger',
  dueOn: '2026-12-09',
  status: 'open',
  officeOnly: false,
  byAgent: false,
  pin: null,
  ...overrides,
})

const minutes = (overrides: Partial<MinutesContent> = {}): MinutesContent => ({
  copy: 'office',
  office: 'Architektur Muster ZT GmbH',
  project: null,
  sheet: 'A-102 Level 2 floor plan',
  documentId: 'a-102',
  revisionNumber: 3,
  asOf: '2026-12-04T15:00:00.000Z',
  day: '2026-12-04',
  meeting: { day: '2026-12-04', present: [], absent: [] },
  items: [item(12), item(16, { kind: 'question', decision: 'not_discussed', decisionText: null, actionBy: null, dueOn: null, status: 'dismissed' })],
  changes: { sinceRevision: 2, rows: [] },
  readings: [],
  distribution: [],
  responses: [],
  contents: ALL_CONTENTS,
  leftOut: null,
  ...overrides,
})

const markups = (bytes: Uint8Array): string[] =>
  [...readZipEntries(bytes)].filter(([path]) => path.endsWith('/markup.bcf')).map(([, content]) => content)

describe('minutes as BCF', () => {
  it('writes what the 2.1 schema takes, also for an item with a person and a date', async () => {
    const schema = [{ fileName: 'markup.xsd', contents: readFileSync(resolve(__dirname, '../../tests/fixtures/bcf-2.1/markup.xsd'), 'utf8') }]
    const written = markups(minutesBcf(minutes(), 'Miriam Hofer').bytes)
    expect(written).toHaveLength(2)
    for (const contents of written) {
      const result = await validateXML({ xml: { fileName: 'markup.xml', contents }, schema })
      expect(result.valid, `${result.rawOutput}\n${contents}`).toBe(true)
    }
  })

  it('makes a topic of each item, with what the meeting decided as its description and comment', () => {
    const { bytes, filename, topics } = minutesBcf(minutes(), 'Miriam Hofer')
    expect({ filename, topics }).toEqual({ filename: 'minutes-A-102-Level-2-floor-plan-2026-12-04.bcfzip', topics: 2 })
    const read = readBcf(bytes).topics
    expect(read.find((topic) => topic.title?.startsWith('12'))).toMatchObject({
      title: '12 · Shaft & lining <Unit 2>',
      topicType: 'Correction',
      topicStatus: 'Open',
      labels: ['Correction'],
      assignedTo: 'Anna Berger',
      description: '40 × 60 cm applies.',
      creationAuthor: 'Miriam Hofer',
      files: [{ filename: 'A-102 Level 2 floor plan' }],
      comments: [{ author: 'Miriam Hofer', text: 'Meeting 2026-12-04: 40 × 60 cm applies.' }],
    })
    expect(read.find((topic) => topic.title?.startsWith('16'))).toMatchObject({ topicType: 'Question', topicStatus: 'Closed', assignedTo: null, description: 'Not discussed.' })
  })

  it('signs with the office when the person has no name', () => {
    expect(markups(minutesBcf(minutes(), ' ').bytes)[0]).toContain('<CreationAuthor>Architektur Muster ZT GmbH</CreationAuthor>')
  })
})
