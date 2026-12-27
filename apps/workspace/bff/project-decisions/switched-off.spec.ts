/** @vitest-environment node */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

const touched = vi.hoisted(() => vi.fn())
vi.mock('@/lib/db', () => ({ getDb: touched, runInTransaction: touched }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: touched }))
vi.mock('@/lib/workos/feature-flags', () => ({ isOrgFeatureEnabled: async () => false }))

import { deskOf } from './desk'
import { buildDecisionLogBlock } from './prompt-block'
import { decisionsAwaitedBy } from './reminders'
import { searchDecisionLog } from './search'
import { sharedDecisions } from './shared-log'

const session = { userId: 'user_1', organizationId: 'org_1', featureFlags: ['collaboration'] } as unknown as AuthorizedSession

beforeEach(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
afterEach(() => vi.unstubAllEnvs())

it('an office that does not hold the decision log gets nothing of it, and no query runs for it', async () => {
  await expect(deskOf(session, 'project', 'read')).rejects.toMatchObject({ status: 403, code: 'feature_disabled' })
  expect(await searchDecisionLog(session, { projectIds: ['project'], query: 'Fenster' } as never, { limit: 5, offset: 0 } as never)).toEqual({ rows: [], total: 0 })
  expect(await decisionsAwaitedBy(session)).toEqual([])
  expect(await sharedDecisions('org_1', ['project'], { standing: 'holds', limit: 5 } as never)).toEqual([])
  expect(await buildDecisionLogBlock('project', 'org_1')).toBeNull()
  expect(touched).not.toHaveBeenCalled()
})
