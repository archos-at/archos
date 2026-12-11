// @disk-inputs: ../../configs/knowledge-packs/at-reading-drawings-golden-cases.json, ../../configs/knowledge-packs/at-golden-cases.json, ../../configs/knowledge-packs/at-project-work-golden-cases.json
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
const cases = pack('at-reading-drawings-golden-cases.json') as GoldenRecord[]
const FIXTURE_PROJECT = 'plan-checks-detail'
const OPERATION = /\b(document-revision-compare|annotation-recheck|document-measure|site-photo-check|project-sheet-list)\b/

describe('the reading-drawings golden cases', () => {
  it('are the four cases of the reading-drawings skill, under keys no other pack uses', () => {
    expect(cases.map((record) => record.key).sort()).toEqual([
      'rd01-new-index',
      'rd02-count',
      'rd03-site-photo',
      'rd04-sheet-index',
    ])
    const others = [...pack('at-golden-cases.json'), ...pack('at-project-work-golden-cases.json')] as GoldenRecord[]
    const other = new Set(others.map((record) => record.key))
    expect(cases.filter((record) => other.has(record.key))).toEqual([])
  })

  it('are asked in the dev fixture project, tagged as reading drawings, and each names the operation its values came from', () => {
    for (const record of cases) {
      expect(record.context.projectName, record.key).toBe(FIXTURE_PROJECT)
      expect(record.tags, record.key).toEqual(expect.arrayContaining(['project-work', 'reading-drawings']))
      const notes = (record.citations ?? []).map((citation) => ('note' in citation ? citation.note : '')).join(' ')
      expect(notes, record.key).toMatch(OPERATION)
    }
  })
})
