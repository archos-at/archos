// @disk-inputs: ../../configs/knowledge-packs/at-count-golden-cases.json, ../../configs/knowledge-packs/at-reading-drawings-golden-cases.json, ../../configs/knowledge-packs/at-golden-cases.json, ../../configs/knowledge-packs/at-project-work-golden-cases.json
/**
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { proposedRecordSchema, type ProposedRecord } from '../platform/wire'

const ROOT = join(process.cwd(), '..', '..')
const pack = (name: string): ProposedRecord[] =>
  proposedRecordSchema.array().parse(JSON.parse(readFileSync(join(ROOT, 'configs', 'knowledge-packs', name), 'utf8')).records)

type GoldenRecord = Extract<ProposedRecord, { type: 'golden_case' }>
const cases = pack('at-count-golden-cases.json') as GoldenRecord[]

describe('the count golden cases', () => {
  it('are the Lacknergasse counts, under keys no other pack uses', () => {
    expect(cases.map((record) => record.key)).toEqual(['ct01-wc', 'ct02-doors', 'ct03-columns'])
    const others = [
      ...pack('at-golden-cases.json'),
      ...pack('at-project-work-golden-cases.json'),
      ...pack('at-reading-drawings-golden-cases.json'),
    ] as GoldenRecord[]
    const other = new Set(others.map((record) => record.key))
    expect(cases.filter((record) => other.has(record.key))).toEqual([])
  })

  it('are asked in Holzbau Wien, tagged as counts, and each names the document-measure call its value came from', () => {
    for (const record of cases) {
      expect(record.context.projectName, record.key).toBe('Holzbau Wien')
      expect(record.tags, record.key).toEqual(expect.arrayContaining(['reading-drawings', 'count']))
      const notes = (record.citations ?? []).map((citation) => ('note' in citation ? citation.note : '')).join(' ')
      expect(notes, record.key).toMatch(/\bdocument-measure\b.*"operation": ?"count"/)
    }
  })

  it('ask every answer to say what its count can miss', () => {
    for (const record of cases) {
      expect(record.expected.values.map((value) => value.label), record.key).toContain('says what a count may miss')
    }
  })
})
