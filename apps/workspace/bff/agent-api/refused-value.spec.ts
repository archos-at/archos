/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { findCallableOperation, visibleRoute } from './policy'
import type { AgentPrincipal } from './principal'

const person = {
  actor: 'external_agent',
  credential: 'person',
  door: 'office',
  clientId: 'c',
  scopes: [],
  session: { organizationId: 'o1', userId: 'u1', role: 'admin', permissions: [], featureFlags: null },
} as unknown as AgentPrincipal

function refusalOf(name: string, input: Record<string, unknown>): string {
  const routed = visibleRoute(person, findCallableOperation(person, name)!, input as never)
  return 'refusal' in routed ? routed.refusal : ''
}

function discriminatorOf(name: string): [string] {
  const op = findCallableOperation(person, name)!
  return ['discriminator' in op ? (op.discriminator as string) : 'view']
}

describe('a refused value names the operation that does it', () => {
  it('points a lookup asked to list at the listing of the same noun', () => {
    expect(refusalOf('document-find', { mode: 'list' })).toContain('document-list does that.')
    expect(refusalOf('document-find', {})).toContain('To list them, call document-list.')
  })

  it('names no other noun’s or verb’s operation for the operation’s own verb or a wrong check', () => {
    expect(refusalOf('document-list', { view: 'list' })).not.toContain('does that')
    expect(refusalOf('project-check', { check: 'x' })).not.toContain('project-list')
  })

  it('never points a request to read at an operation that changes something', () => {
    expect(refusalOf('project-get', { view: 'status' })).not.toContain('project-update')
  })

  it.each([
    ['issue-import', 'delete'],
    ['document-reingest', 'bin'],
    ['document-upload', 'delete-permanently'],
    ['document-upload', 'bin'],
    ['file-run-change', 'bin'],
  ])('never points at a delete: %s %s', (name, value) => {
    const [discriminator] = discriminatorOf(name)
    expect(refusalOf(name, { [discriminator]: value })).not.toContain('does that')
  })

  it('says nothing about a listing for an operation that writes', () => {
    expect(refusalOf('document-upload', { as: 'zzz' })).not.toContain('document-list')
  })
})
