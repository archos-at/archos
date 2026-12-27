// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { findOperation } from '@/lib/agent-api/catalog'
import { validateOperationInput } from '@/lib/agent-api/dispatch'
import { inputSchemaOf } from '@/lib/agent-api/discovery-input-schema'
import { AGENT_CHANGES } from './service'

const op = findOperation('annotation-update')!
const params = { id: 'doc_1', annotationId: 'ann_1' }
const update = (body: unknown) => () => validateOperationInput(op, { params, body })

describe('what an agent may send to change an annotation', () => {
  it('asks for the note it requires, and says nothing about other callers', () => {
    const body = (inputSchemaOf(op).properties as Record<string, { required?: string[]; properties: Record<string, { description?: string }> }>).body
    expect(body.required).toEqual(['note'])
    expect(JSON.stringify(body)).not.toContain('refused from anyone else')
    expect(body.properties.note.description).toContain('your reply in the thread')
  })

  it('takes exactly the fields the route lets an agent change', () => {
    const body = (inputSchemaOf(op).properties as Record<string, { properties: object }>).body
    expect(new Set(Object.keys(body.properties))).toEqual(AGENT_CHANGES)
  })

  it('refuses a change without a note, a note without a change, and a field only the person changes', () => {
    expect(update({ status: 'resolved' })).toThrow(/needs "note"/)
    expect(update({ note: 'Fixed on site' })).toThrow(/Name at least one change/)
    expect(update({ note: 'Moved', carryToCurrent: true })).toThrow(/carryToCurrent/)
    expect(update({ note: 'Fixed on site', status: 'resolved' })).not.toThrow()
  })
})
