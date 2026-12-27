/**
 * @vitest-environment node
 */
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/lib/workos/feature-flags', () => ({ isOrgFeatureEnabled: vi.fn(async () => false), isTaskAutomationEnabledForOrg: vi.fn(async () => true) }))
vi.mock('@/lib/projects/repository', () => ({ findProjectTenancy: vi.fn() }))

import { findProjectTenancy } from '@/lib/projects/repository'
import { featureEntitlement } from './feature-entitlement'

const PROJECT = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'

beforeEach(() => vi.clearAllMocks())

it.each([
  ['closed', 'org_123', false],
  ['active', 'org_123', true],
  ['closed', 'org_other', true],
] as const)('a %s project of %s allows tasks: %s', async (status, organizationId, tasks) => {
  vi.mocked(findProjectTenancy).mockResolvedValue({ organizationId, deletedAt: null, status })
  await expect(featureEntitlement('org_123', PROJECT)).resolves.toMatchObject({ tasks })
})
