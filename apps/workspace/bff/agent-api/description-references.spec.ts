/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'


import { BACKEND_OPERATIONS } from './backend-operations'
import { AGENT_OPERATIONS, RENAMED_OPERATIONS } from './catalog'
import { inputSchemaOf } from './discovery-input-schema'
import { type Credential, isAnyValueOfferedTo } from './exposure'
import { RENAMED_BACKEND_OPERATIONS } from './policy'

const ALL = [...AGENT_OPERATIONS, ...BACKEND_OPERATIONS]
const NAMES = new Set(ALL.map((op) => op.name))
const AUDIENCES: readonly Credential[] = ['person', 'turn']
const SENSITIVE = new Set(AGENT_OPERATIONS.filter((op) => op.sensitivity).map((op) => op.name))
const RENAMED = new Set([...Object.keys(RENAMED_OPERATIONS), ...Object.keys(RENAMED_BACKEND_OPERATIONS)])

const seenBy = (credential: Credential, name: string): boolean =>
  isAnyValueOfferedTo(credential, name) && !(credential === 'turn' && SENSITIVE.has(name))

type SchemaNode = { readonly description?: unknown; readonly properties?: Record<string, SchemaNode>; readonly [key: string]: unknown }

function schemaDescriptions(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) schemaDescriptions(item, found)
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key === 'description' && typeof value === 'string') found.push(value)
      else schemaDescriptions(value, found)
    }
  }
  return found
}

function textsOf(op: (typeof ALL)[number]): string[] {
  const schema = 'inputSchema' in op ? (op.inputSchema as SchemaNode) : (inputSchemaOf(op) as SchemaNode)
  return [op.description, ...schemaDescriptions(schema)]
}

function brokenReferences(): string[] {
  const broken = new Set<string>()
  for (const audience of AUDIENCES) {
    for (const op of ALL) {
      if (!seenBy(audience, op.name)) continue
      for (const text of textsOf(op)) {
        for (const word of text.match(/[a-z][a-z0-9]*(?:-[a-z0-9]+)+/g) ?? []) {
          if (word === op.name) continue
          if (RENAMED.has(word)) broken.add(`${audience}: ${op.name} → renamed ${word}`)
          else if (NAMES.has(word) && !seenBy(audience, word)) broken.add(`${audience}: ${op.name} → ${word}`)
        }
      }
    }
  }
  return [...broken].sort()
}

const BASELINE: readonly string[] = [
  'turn: project-folder-access-get → project-folder-access-set',
]

describe('descriptions and schemas name only operations the door offers', () => {
  it('has no reference beyond the baseline, and the baseline holds no fixed one', () => {
    expect(brokenReferences()).toEqual([...BASELINE].sort())
  })
})
