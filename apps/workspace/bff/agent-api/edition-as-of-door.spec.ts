/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { baseKnowledgeTimeOperations } from './catalog/base-knowledge-time'
import { knowledgeGet } from './catalog/knowledge-operations'
import { MERGED_ROUTES } from './catalog/merged-routes'
import { OperationInputError, validateOperationInput } from './dispatch'
import { inputSchemaOf } from './discovery-input-schema'

type Node = { description?: string; properties?: Record<string, Node> }

const [editionAsOf, workList] = baseKnowledgeTimeOperations

const query = (inputSchemaOf(editionAsOf) as Node).properties?.query as Node

const refusalOf = (given: Record<string, string>): string => {
  try {
    validateOperationInput(editionAsOf, {
      query: { workId: 'work:oib-rl-2', territoryId: 'AT-6', ...given },
    })
  } catch (error) {
    if (error instanceof OperationInputError) return error.message
    throw error
  }
  return ''
}

describe('knowledge-get view edition-as-of at the door', () => {
  it('shows real ids as examples and where the work ids come from', () => {
    expect(query.properties?.workId?.description).toContain('work:oib-rl-2')
    expect(query.properties?.workId?.description).toContain('knowledge-get `view: works`')
    expect(JSON.stringify(query)).not.toContain('work:at-wien-bo')
  })

  it('says in the schema the client reads that it is asked exactly one way', () => {
    expect(query.description).toContain('Ask one way only')
    for (const field of ['asOf', 'projectId', 'procedureId'])
      expect(query.properties?.[field]?.description).toContain('Ask one way only')
  })

  it('names territoryId among the inputs the caller reads for edition-as-of', () => {
    expect(knowledgeGet.description).toMatch(/`edition-as-of`[^;]*territoryId/)
    expect(editionAsOf.description).toContain('territoryId')
  })

  it('reports a missing way of asking against asOf', () => {
    const refusal = refusalOf({})
    expect(refusal).toContain('"asOf" as sent: missing')
    expect(refusal).not.toMatch(/query\.|""/)
  })

  it('reports a second way of asking against its own field', () => {
    expect(refusalOf({ asOf: '2026-12-17', filedOn: '2026-01-01' })).toContain('"filedOn" as sent: asked 2 ways at once')
  })

  it('offers the list of works beside it', () => {
    expect(MERGED_ROUTES['knowledge-get'].works).toBe(workList.name)
    expect(workList.path).toBe('/api/base-knowledge/works')
  })
})
