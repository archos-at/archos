/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { recordSchemas } from './record-schemas'
import { PROPOSED_RECORD_TYPES } from './wire'

describe('recordSchemas', () => {
  const all = recordSchemas([...PROPOSED_RECORD_TYPES])

  it('writes what the record types share once, so all of them stay a read of two or three pages', () => {
    expect(
      JSON.stringify(all).length,
      'The knowledge schemas outgrew what a model reads at once. Write a part the types repeat once and reference it ' +
        '(`referenceTables`, record-schemas.ts), or shorten descriptions; do not raise the limit.',
    ).toBeLessThanOrEqual(40_500)
  })

  it('leaves out a default of null or none, which says only what leaving the field out says', () => {
    const text = JSON.stringify(all)
    expect(text).not.toContain('"default":null')
    expect(text).not.toContain('"default":[]')
    expect(text).toContain('"default":{}')
  })

  it('says once that every object is closed, and keeps what an open map takes', () => {
    const text = JSON.stringify(all)
    expect(all.closed).toContain('any other is refused')
    expect(text).not.toContain('"additionalProperties":false')
    expect(text).toContain('"additionalProperties":{')
  })

  it('writes the decision table once, and a ruleset’s body and an edition’s scope reference it', () => {
    const text = JSON.stringify(all.recordTypes)
    expect(all.$defs?.['decision_table.v1']).toMatchObject({ type: 'object', required: expect.arrayContaining(['inputs', 'rows']) })
    expect(JSON.stringify(all.recordTypes.ruleset)).toContain('"$ref":"#/$defs/decision_table.v1"')
    expect(JSON.stringify(all.recordTypes.edition)).toContain('"$ref":"#/$defs/decision_table.v1"')
    expect(text).not.toContain('"examples":{"default":[]')
  })

  it('writes the citation once, and every record’s citations reference it', () => {
    expect(all.citation).toMatchObject({ type: 'object' })
    for (const [type, schema] of Object.entries(all.recordTypes)) expect(JSON.stringify(schema), type).toContain('"items":{"$ref":"#/citation"}')
    expect(JSON.stringify(all.recordTypes)).not.toContain('platform-knowledge-citation-capture')
  })

  it('writes a sub-schema the types repeat once, and every use of it references it', () => {
    const shared = Object.entries(all.$defs ?? {}).filter(([name]) => name.startsWith('shared_'))
    expect(shared.length).toBeGreaterThan(0)
    const text = JSON.stringify(all.recordTypes)
    for (const [name, schema] of shared) {
      expect(text).toContain(`"$ref":"#/$defs/${name}"`)
      expect(text).not.toContain(JSON.stringify(schema))
    }
  })
})
