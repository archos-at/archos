/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { describeOperation } from './discovery'
import type { AgentPrincipal } from './principal'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const person: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] }

describe('a renamed operation described under its old name', () => {
  it('says the old name is now the new one before the description', () => {
    const result = describeOperation({ principal: person }, { name: 'document-search' })
    const first = (result.content[0] as { text: string }).text.split('\n')[0]
    expect(first).toBe('"document-search" is now workspace-search; call workspace-search instead.')
    expect(result.structuredContent).toMatchObject({ name: 'workspace-search' })
  })
})
