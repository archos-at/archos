/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { findOperation } from './catalog'
import { knowledgeGet } from './catalog/knowledge-operations'
import { OperationInputError, validateOperationInput } from './dispatch'
import { variantSchemaOf } from './discovery-input-schema'

type Node = { description?: string; properties?: Record<string, Node> }

const query = (variantSchemaOf(knowledgeGet, 'edition-as-of') as Node).properties?.query as Node

const refusalOf = (given: Record<string, string>): string => {
  try {
    validateOperationInput(findOperation('base-knowledge-edition-as-of')!, {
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

  it('reports a missing way of asking against query.asOf', () => {
    const refusal = refusalOf({})
    expect(refusal).toContain('query.asOf: missing')
    expect(refusal).not.toContain('query.:')
  })

  it('reports a second way of asking against its own field', () => {
    expect(refusalOf({ asOf: '2026-12-17', filedOn: '2026-01-01' })).toContain('query.filedOn: asked 2 ways at once')
  })

  it('offers the list of works beside it', () => {
    expect(knowledgeGet.variants.works).toBeDefined()
    expect(findOperation('base-knowledge-work-list')?.path).toBe('/api/base-knowledge/works')
  })
})
