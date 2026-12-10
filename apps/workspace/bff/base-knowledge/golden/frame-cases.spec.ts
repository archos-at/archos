// @disk-inputs: ../../configs/knowledge-packs/at-frame-golden-cases.json, ../../configs/knowledge-packs/at-reading-drawings-golden-cases.json, ../../configs/knowledge-packs/at-golden-cases.json, ../../configs/knowledge-packs/at-project-work-golden-cases.json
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
const cases = pack('at-frame-golden-cases.json') as GoldenRecord[]

describe('the frame golden cases', () => {
  it('start the frame set, under keys no other pack uses', () => {
    expect(cases.map((record) => record.key)).toEqual(['fr01-kitchen', 'fr02-bath', 'fr03-office'])
    const others = [
      ...pack('at-golden-cases.json'),
      ...pack('at-project-work-golden-cases.json'),
      ...pack('at-reading-drawings-golden-cases.json'),
    ] as GoldenRecord[]
    const other = new Set(others.map((record) => record.key))
    expect(cases.filter((record) => other.has(record.key))).toEqual([])
  })

  it('are each asked about a place framed on a plan of their project, tagged as a frame', () => {
    for (const record of cases) {
      expect(record.context.projectName, record.key).toBe('plan-checks-detail')
      expect(record.context.focus?.file, record.key).toBe('EG_Grundriss_Index_C.pdf')
      expect(record.tags, record.key).toEqual(expect.arrayContaining(['reading-drawings', 'frame']))
    }
  })

  it('name the document-measure call their values came from', () => {
    for (const record of cases) {
      const notes = (record.citations ?? []).map((citation) => ('note' in citation ? citation.note : '')).join(' ')
      expect(notes, record.key).toMatch(/\bdocument-measure\b.*"operation": ?"rooms_detected"/)
    }
  })
})
