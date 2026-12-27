/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/budgets/ingest-allowance', () => ({ resolveIngestLimit: vi.fn() }))
vi.mock('@/lib/budgets/policy-lookup', () => ({ getOrgBudget: vi.fn() }))
vi.mock('@/lib/pricing/service', () => ({
  creditsToCostUsd: (credits: number) => credits * 0.01,
  getEffectivePricing: vi.fn(async () => ({})),
}))

import { resolveIngestLimit } from '@/lib/budgets/ingest-allowance'
import { getOrgBudget } from '@/lib/budgets/policy-lookup'
import { officeKeyLimitUsd } from './office-key-limit'

const budgeted = (monthlyLimit: number | null, ingest: number | null, dailyLimit: number | null = null) => {
  vi.mocked(getOrgBudget).mockResolvedValue({ monthlyLimit, dailyLimit } as never)
  vi.mocked(resolveIngestLimit).mockResolvedValue({ limit: ingest } as never)
}

describe('officeKeyLimitUsd', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    [10_000, 10_000, 250],
    [20_000, 10_000, 375],
  ])('stands a quarter above a budget of %d credits and an ingest allowance of %d', async (budget, ingest, usd) => {
    budgeted(budget, ingest)
    expect(await officeKeyLimitUsd('org_1')).toBe(usd)
  })

  it('leaves the whole chat budget when bulk ingest has spent its allowance', async () => {
    budgeted(10_000, 10_000)
    const ingestSpentUsd = 100
    expect((await officeKeyLimitUsd('org_1')) - ingestSpentUsd).toBeGreaterThan(100)
  })

  it('takes a month of daily budgets where there is no monthly one', async () => {
    budgeted(null, 10_000, 1_000)
    expect(await officeKeyLimitUsd('org_1')).toBe(513)
  })

  it.each([
    [null, 10_000, 750],
    [10_000, null, 750],
    [null, 100_000, 1875],
  ])('caps an unlimited budget (%s) or ingest allowance (%s) without eating into the other', async (budget, ingest, usd) => {
    budgeted(budget, ingest)
    expect(await officeKeyLimitUsd('org_1')).toBe(usd)
  })

  it('stays within what OpenRouter takes as a limit', async () => {
    budgeted(10_000, 999_999_999_999)
    expect(await officeKeyLimitUsd('org_1')).toBe(999_999)
  })
})
