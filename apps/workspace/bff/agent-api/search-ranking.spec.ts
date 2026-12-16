/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { searchOperations } from './discovery'
import type { AgentPrincipal } from './principal'

const session = {
  userId: 'user_eval',
  email: 'eval@example.test',
  name: 'Eval',
  accessToken: '',
  organizationId: 'org_eval',
  organizationMembershipId: 'om_eval',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const agent: AgentPrincipal = { actor: 'external_agent', session, clientId: 'eval', scopes: [] }
const ctx = { principal: agent, mode: 'search' as const }

function topNames(query: string, limit = 3): string[] {
  const result = searchOperations(ctx, { query, limit })
  return ((result.structuredContent as { operations: { name: string }[] }).operations ?? []).map((op) => op.name)
}

const FOUND_IN_THE_FIRST_THREE: ReadonlyArray<readonly [string, string]> = [
  ['which OIB guidelines apply to project', 'knowledge-search'],
  ['what does the project require under building law', 'knowledge-search'],
  ['ask piloti', 'agent-ask-create'],
  ['ask Piloti a question about the project', 'agent-ask-create'],
  ['passage read exact match in building law text', 'passage-read'],
  ['quote a clause from an OIB guideline', 'passage-read'],
  ['Austrian law paragraph Bauordnung', 'law-lookup'],
  ['find documents by file name', 'document-by-name-resolve'],
  ['download link for a document', 'document-download'],
  ['IFC model storeys rooms', 'bim-model-query'],
  ['project memory', 'project-memory-list'],
  ['list projects', 'project-list'],
  ['add member project', 'project-person-add'],
  ['search documents for a topic', 'knowledge-search'],
  ['rename a document', 'document-rename'],
  ['undo deleting a document', 'document-restore'],
  ['create a task', 'task-create'],
  ['open points of the project', 'project-annotation-list'],
  ['incoming email', 'inbound-mail-list'],
  ['file email attachment', 'inbound-mail-file'],
  ['project email address', 'inbound-mail-address-get'],
  ['E-Mail-Anhang ablegen', 'inbound-mail-file'],
  ['email thread of the project', 'mail-thread-list'],
  ['stop following email thread', 'mail-thread-unfollow'],
  ['create folder', 'folder-change'],
  ['Ordner anlegen', 'folder-change'],
  ['rename a folder', 'folder-change'],
  ['restore a deleted folder', 'folder-change'],
  ['delete folder', 'folder-change'],
  ['ensure folder path exists', 'folder-change'],
  ['list folders of the project', 'folder-list'],
  ['list the bin of the project', 'folder-list'],
]

describe('search-operations for the requests agents typed', () => {
  it.each(FOUND_IN_THE_FIRST_THREE)('finds %s → %s in the first three', (query, wanted) => {
    expect(topNames(query)).toContain(wanted)
  })

  it('ranks the operation whose summary opens with the verb first among same-named ones', () => {
    expect(topNames('ask piloti')[0]).toBe('agent-ask-create')
  })

  it('never ranks by a fragment inside a word: "to" is not in "restore"', () => {
    expect(topNames('which OIB guidelines apply to project', 10)).not.toContain('project-restore')
  })
})
