/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'


import { BACKEND_OPERATIONS } from './backend-operations'
import { AGENT_OPERATIONS } from './catalog'
import { type Credential, isOfferedTo } from './exposure'

const ALL = [...AGENT_OPERATIONS, ...BACKEND_OPERATIONS]
const NAMES = new Set(ALL.map((op) => op.name))
const AUDIENCES: readonly Credential[] = ['person', 'turn']
const SENSITIVE = new Set(AGENT_OPERATIONS.filter((op) => op.sensitivity).map((op) => op.name))

const seenBy = (credential: Credential, name: string): boolean =>
  isOfferedTo(credential, name) && !(credential === 'turn' && SENSITIVE.has(name))

function brokenReferences(): string[] {
  const broken = new Set<string>()
  for (const audience of AUDIENCES) {
    for (const op of ALL) {
      if (!seenBy(audience, op.name)) continue
      for (const word of op.description.match(/[a-z][a-z0-9]*(?:-[a-z0-9]+)+/g) ?? []) {
        if (word === op.name || !NAMES.has(word)) continue
        if (!seenBy(audience, word)) broken.add(`${audience}: ${op.name} → ${word}`)
      }
    }
  }
  return [...broken].sort()
}

const BASELINE: readonly string[] = [
  'turn: bim-model-query → ifc-measure',
  'turn: project-folder-access-get → project-folder-access-set',
]

describe('descriptions name only operations the door offers', () => {
  it('has no reference beyond the baseline, and the baseline holds no fixed one', () => {
    expect(brokenReferences()).toEqual([...BASELINE].sort())
  })
})
