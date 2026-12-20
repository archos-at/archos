/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const listOrganizationFeatureFlags = vi.fn()

function paginated(...pages: { slug: string }[][]) {
  return {
    data: pages[0] ?? [],
    autoPagination: async () => pages.flat(),
  }
}

vi.mock('./client', () => ({
  getWorkOS: () => ({ featureFlags: { listOrganizationFeatureFlags } }),
}))

import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import {
  _clearFeatureFlagCache,
  enabledPostAnswerStages,
  isMemoryReflectionEnabled,
  isOrgFeatureEnabled,
  isTaskAutomationEnabledForOrg,
} from './feature-flags'

const MEMORY_REFLECTION = FEATURE_FLAGS.memoryReflection

beforeEach(async () => {
  vi.stubEnv('REQUIRE_AUTH', 'true')
  vi.stubEnv('WORKOS_API_KEY', 'sk_test')
  await _clearFeatureFlagCache('org-1')
  listOrganizationFeatureFlags.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('isOrgFeatureEnabled', () => {
  it('is true when the slug is among the org’s enabled flags', async () => {
    listOrganizationFeatureFlags.mockResolvedValue(paginated([{ slug: MEMORY_REFLECTION }, { slug: 'other' }]))
    await expect(isOrgFeatureEnabled(MEMORY_REFLECTION, 'org-1')).resolves.toBe(true)
    expect(listOrganizationFeatureFlags).toHaveBeenCalledWith({ organizationId: 'org-1' })
  })

  it('reads past the first page, because the endpoint returns ten at a time', async () => {
    listOrganizationFeatureFlags.mockResolvedValue(
      paginated(Array.from({ length: 10 }, (_, i) => ({ slug: `filler-${i}` })), [
        { slug: MEMORY_REFLECTION },
      ]),
    )

    await expect(isOrgFeatureEnabled(MEMORY_REFLECTION, 'org-1')).resolves.toBe(true)
  })

  it('is false when the slug is not enabled for the org', async () => {
    listOrganizationFeatureFlags.mockResolvedValue(paginated([{ slug: 'other' }]))
    await expect(isOrgFeatureEnabled(MEMORY_REFLECTION, 'org-1')).resolves.toBe(false)
  })

  it('is false when there is no org, whatever kind the flag is', async () => {
    await expect(isOrgFeatureEnabled(MEMORY_REFLECTION, null)).resolves.toBe(false)
    await expect(isOrgFeatureEnabled(FEATURE_FLAGS.skills, undefined)).resolves.toBe(false)
    expect(listOrganizationFeatureFlags).not.toHaveBeenCalled()
  })

  it('is false when there is no WorkOS API key', async () => {
    vi.stubEnv('WORKOS_API_KEY', '')
    await expect(isOrgFeatureEnabled(MEMORY_REFLECTION, 'org-1')).resolves.toBe(false)
    expect(listOrganizationFeatureFlags).not.toHaveBeenCalled()
  })

  it('fails closed when evaluation throws', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    listOrganizationFeatureFlags.mockRejectedValue(new Error('feature not on plan'))
    await expect(isOrgFeatureEnabled(MEMORY_REFLECTION, 'org-1')).resolves.toBe(false)
  })

  it('caches per org (no second WorkOS call within the TTL)', async () => {
    listOrganizationFeatureFlags.mockResolvedValue(paginated([{ slug: MEMORY_REFLECTION }]))
    await isOrgFeatureEnabled(MEMORY_REFLECTION, 'org-1')
    await isOrgFeatureEnabled(MEMORY_REFLECTION, 'org-1')
    expect(listOrganizationFeatureFlags).toHaveBeenCalledTimes(1)
  })
})

describe('a deployment that authenticates nobody (REQUIRE_AUTH not true)', () => {
  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'false')
  })

  it('serves every rollout, with or without an organization, and asks WorkOS nothing', async () => {
    await expect(isOrgFeatureEnabled(MEMORY_REFLECTION, 'org-1')).resolves.toBe(true)
    await expect(isMemoryReflectionEnabled(undefined)).resolves.toBe(true)
    await expect(enabledPostAnswerStages(undefined)).resolves.toEqual(['memory_reflection', 'follow_ups'])
    expect(listOrganizationFeatureFlags).not.toHaveBeenCalled()
  })

  it('withholds every entitlement — tasks included', async () => {
    await expect(isTaskAutomationEnabledForOrg('org-1')).resolves.toBe(false)
    await expect(isOrgFeatureEnabled(FEATURE_FLAGS.skills, 'org-1')).resolves.toBe(false)
    expect(listOrganizationFeatureFlags).not.toHaveBeenCalled()
  })
})

describe('isMemoryReflectionEnabled', () => {
  it('reads no environment fallback — MEMORY_REFLECTION_ENABLED is gone', async () => {
    vi.stubEnv('MEMORY_REFLECTION_ENABLED', 'true')
    listOrganizationFeatureFlags.mockResolvedValue(paginated([{ slug: 'other' }]))
    await expect(isMemoryReflectionEnabled('org-1')).resolves.toBe(false)
  })
})

describe('enabledPostAnswerStages', () => {
  it('lists a stage whose flag is on for the org', async () => {
    listOrganizationFeatureFlags.mockResolvedValue(paginated([{ slug: MEMORY_REFLECTION }]))
    await expect(enabledPostAnswerStages('org-1')).resolves.toEqual(['memory_reflection'])
  })

  it('omits a stage whose flag is off — the kill switch, per turn', async () => {
    listOrganizationFeatureFlags.mockResolvedValue(paginated([{ slug: 'other' }]))
    await expect(enabledPostAnswerStages('org-1')).resolves.toEqual([])
  })
})
