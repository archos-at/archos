/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { BACKEND_OPERATIONS } from './backend-operations'
import { DOOR_OPERATIONS, MERGED_OPERATIONS } from './catalog'
import { isOnDoor } from './exposure'

const AGENT_OPERATION_CEILING = 386

const PLATFORM_OPERATION_CEILING = 78

const VARIANTS_PER_OPERATION_CEILING = 13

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

const onPlatform = DOOR_OPERATIONS.filter((op) => isOnDoor(op.name, 'platform')).map((op) => op.name)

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

  it('number at most PLATFORM_OPERATION_CEILING on the platform door', () => {
    expect(
      onPlatform.length,
      `${onPlatform.length} operations are on the platform door, over the ceiling of ${PLATFORM_OPERATION_CEILING}. Add a variant ` +
        'to an existing platform operation, or get the owner’s OK before you raise PLATFORM_OPERATION_CEILING.',
    ).toBeLessThanOrEqual(PLATFORM_OPERATION_CEILING)
  })

  it('merge at most VARIANTS_PER_OPERATION_CEILING variants into one operation', () => {
    const wide = MERGED_OPERATIONS.filter((op) => Object.keys(op.variants).length > VARIANTS_PER_OPERATION_CEILING)
    expect(
      wide.map((op) => op.name),
      'An operation with this many variants is several acts under one name: split it by noun.',
    ).toEqual([])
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
