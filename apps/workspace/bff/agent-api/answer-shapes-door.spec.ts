// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn() }))
vi.mock('./conversation-audience', () => ({ conversationAudienceOf: vi.fn(async () => null) }))

import { describeOperation, searchOperations } from './discovery'
import type { AgentPrincipal } from './principal'
import type { McpCallContext } from './telemetry'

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
const ctx: McpCallContext = { principal: person }

const textOf = (result: ReturnType<typeof describeOperation>): string => (result.content[0] as { text: string }).text

const described = (args: { name: string; variant?: string; field?: string }) => textOf(describeOperation(ctx, args))

describe('what a script-run call resolves to, where an agent reads about an operation', () => {
  beforeEach(() => vi.stubEnv('CODE_RUNNER_URL', 'http://runner.test'))
  afterEach(() => vi.unstubAllEnvs())

  it('is in describe-operation, beside the input', () => {
    expect(described({ name: 'conversation-get', variant: 'list' })).toContain('A script-run call resolves to:\n{ conversations: ListedConversation[]; nextCursor: string | null }\n')
  })

  it('is the chosen variant’s, and no variant’s until one is chosen', () => {
    expect(described({ name: 'task-get' })).not.toContain('resolves to:')
    expect(described({ name: 'task-get', variant: 'list' })).toContain('{ nextCursor: string | null; tasks: TaskView[] }')
  })

  it('opens a type it keeps closed through field', () => {
    const projects = { name: 'project-list', variant: 'projects' }
    expect(described(projects)).toContain('Evidence2 {…}')
    expect(described(projects)).toContain('A type shown as {…} opens with describe-operation and field set to its name.')
    expect(described({ ...projects, field: 'Evidence2' })).toContain('project-list answers with this type:\nEvidence2 = {')
    expect(described({ ...projects, field: 'Nobody' })).toContain('no field "Nobody"')
  })

  it('comes with the clear match of a search', () => {
    expect(textOf(searchOperations(ctx, { query: 'project-create' }))).toContain('Clear match: project-create.')
    expect(textOf(searchOperations(ctx, { query: 'project-create' }))).toContain('A script-run call resolves to:\n{')
  })

  it('is left out where no script can run', () => {
    vi.stubEnv('CODE_RUNNER_URL', '')
    expect(described({ name: 'conversation-get', variant: 'list' })).not.toContain('resolves to:')
  })
})
