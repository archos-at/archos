/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest'
import { buildCollectionScopeHeader, computeCollectionScope } from '@/lib/retrieval-scope/collection-scope'

const baseSession = {
  userId: 'user_1',
  email: 'a@b.com',
  name: null,
  accessToken: 'tok',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}

describe('computeCollectionScope', () => {
  it('does not double-prefix already-prefixed conversation corpus', () => {
    expect(computeCollectionScope(baseSession, { conversationId: 's_uuid-123' })).toEqual([
      'base_corpus',
      's_uuid-123',
    ])
  })

  it('returns ordered base, project, conversation', () => {
    expect(
      computeCollectionScope(baseSession, { projectId: 'abc', conversationId: 'uuid-123' }),
    ).toEqual(['base_corpus', 'proj_abc', 's_uuid-123'])
  })
})

describe('buildCollectionScopeHeader', () => {
  it('encodes scope as base64url JSON', () => {
    const scope = ['base_corpus', 'proj_abc', 's_uuid-123']
    const header = buildCollectionScopeHeader(scope)
    expect(Buffer.from(header, 'base64url').toString('utf-8')).toEqual(
      JSON.stringify(scope),
    )
  })
})
