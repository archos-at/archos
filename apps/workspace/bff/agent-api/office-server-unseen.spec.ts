/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordCapabilityMissing: vi.fn() }))

import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'
import { describeOperation } from './discovery'
import { searchOperations } from './discovery-search'
import { guideText } from './door'
import { isMerged } from './operation'
import { visibleBackendOperations, visibleOperations, visibleVariants } from './policy'
import type { AgentPrincipal } from './principal'

const FLAG = 'file-server'
const SAID = /\/server\/|office['’]s own (file )?server|server-file/i

const person = (featureFlags: string[]): AgentPrincipal => ({
  actor: 'external_agent',
  credential: 'person',
  session: { userId: 'user_1', email: 'a@example.test', name: null, accessToken: '', organizationId: 'org_1', organizationMembershipId: 'om_1', role: 'admin', permissions: [], featureFlags },
  clientId: 'client_1',
  scopes: [],
})

function readAtTheDoor(principal: AgentPrincipal): Map<string, string> {
  const said = (input: Parameters<typeof describeOperation>[1]) => JSON.stringify(describeOperation({ principal }, input))
  const read = new Map([['guide', guideText(principal)]])
  for (const { name } of visibleBackendOperations(principal)) read.set(name, said({ name }))
  for (const op of visibleOperations(principal)) {
    read.set(op.name, said({ name: op.name }))
    if (isMerged(op)) for (const variant of visibleVariants(principal, op)) read.set(`${op.name} ${variant}`, said({ name: op.name, variant }))
  }
  return read
}

const speaking = (principal: AgentPrincipal) => [...readAtTheDoor(principal)].filter(([, text]) => SAID.test(text)).map(([name]) => name)

beforeEach(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
afterEach(() => vi.unstubAllEnvs())

it('an agent in an office that cannot link its server reads nothing about one', () => {
  expect(speaking(person(REGISTRY_FLAG_SLUGS.filter((flag) => flag !== FLAG)))).toEqual([])
})

it('an agent in an office that can link its server reads where to look and how to copy', () => {
  expect(speaking(person([...REGISTRY_FLAG_SLUGS]))).toEqual(expect.arrayContaining(['guide', 'files-browse', 'document-look', 'document-upload server']))
})

it.each(['look into the office’s own file server folder', 'link a server folder to a project', 'disconnect the file server', 'invite IT to connect the server'])(
  'a search for “%s” tells an office of it only where it is switched on',
  (query) => {
    const found = (flags: readonly string[]) => JSON.stringify(searchOperations({ principal: person([...flags]) }, { query }))
    const HINT = /server/i
    expect(found(REGISTRY_FLAG_SLUGS.filter((flag) => flag !== FLAG))).not.toMatch(HINT)
    expect(found(REGISTRY_FLAG_SLUGS)).toMatch(HINT)
  }
)
