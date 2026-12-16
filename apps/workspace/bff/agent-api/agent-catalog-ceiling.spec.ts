/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { BACKEND_OPERATIONS } from './backend-operations'
import { DOOR_OPERATIONS } from './catalog'
import { isOnDoor } from './exposure'

const AGENT_OPERATION_CEILING = 386

const AGENT_NOUNS = [
  'agent',
  'annotation',
  'answer',
  'assignment',
  'base-knowledge',
  'bim',
  'bin',
  'citation',
  'classification',
  'conversation',
  'coverage',
  'cross-project',
  'deletion',
  'design-system',
  'diagram',
  'document',
  'drawing',
  'dxf',
  'feedback',
  'files',
  'folder',
  'hold',
  'ifc',
  'inbound-mail',
  'inbox',
  'knowledge',
  'law',
  'mail',
  'memory',
  'mention',
  'model-marks',
  'norm',
  'office',
  'organization',
  'passage',
  'personal-memory',
  'project',
  'proposal',
  'quarantine',
  'release-note',
  'review',
  'revision',
  'root-sort',
  'saved-search',
  'session-document',
  'sharing',
  'site',
  'skill',
  'task',
  'upload-batch',
  'workspace',
] as const

const offered = [...DOOR_OPERATIONS, ...BACKEND_OPERATIONS]
  .filter((op) => isOnDoor(op.name, 'office'))
  .map((op) => op.name)

const nounOf = (name: string): string | undefined =>
  AGENT_NOUNS.filter((noun) => name === noun || name.startsWith(`${noun}-`)).sort((a, b) => b.length - a.length)[0]

describe('the operations agents are offered stay few (ADR-0223)', () => {
  it('number at most AGENT_OPERATION_CEILING on the office door', () => {
    expect(
      offered.length,
      `${offered.length} operations are offered to agents, over the ceiling of ${AGENT_OPERATION_CEILING}. Add what you need ` +
        'as a variant of an existing operation (mergeOperations in bff/agent-api/variants.ts, docs/design/agent-catalog-consolidation.md), ' +
        'or get the owner’s OK before you raise AGENT_OPERATION_CEILING.',
    ).toBeLessThanOrEqual(AGENT_OPERATION_CEILING)
  })

  it('each start with a noun of AGENT_NOUNS, so a new noun is a change of its own', () => {
    const without = offered.filter((name) => nounOf(name) === undefined)
    expect(
      without,
      'Name the operation after a noun the catalog has (AGENT_NOUNS), as <noun>-<verb>, or add its noun there with the reason it is new.',
    ).toEqual([])
  })

  it('lists no noun that no offered operation uses', () => {
    const used = new Set(offered.map(nounOf))
    expect(AGENT_NOUNS.filter((noun) => !used.has(noun))).toEqual([])
  })
})
