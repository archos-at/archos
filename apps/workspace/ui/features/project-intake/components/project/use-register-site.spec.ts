import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { RegisterSite } from '@/lib/site-resolution/wire'
import { useRegisterSite } from './use-register-site'

const site = (addressId: string, referenceDate: string) =>
  ({ addressId, label: 'Herrengasse 16, 8010 Graz', register: { id: 'at-bev', referenceDate, attribution: `as of ${referenceDate}` } }) as RegisterSite

const client = (answer: RegisterSite): SiteResolutionClient & { resolve: ReturnType<typeof vi.fn> } =>
  ({ resolve: vi.fn(async () => ({ status: 'verified', typed: answer.label, site: answer })), setSite: vi.fn() }) as unknown as SiteResolutionClient & {
    resolve: ReturnType<typeof vi.fn>
  }

const stored = { label: 'Herrengasse 16, 8010 Graz', addressId: 'at-bev:42', referenceDate: '2025-10-01' }

describe('useRegisterSite', () => {
  afterEach(cleanup)

  test('the stored address, resolved again, gives its authority and attribution', async () => {
    const lookup = client(site('at-bev:42', '2025-10-01'))
    const { result } = renderHook(() => useRegisterSite(lookup, stored))
    await waitFor(() => expect(result.current?.register.attribution).toBe('as of 2025-10-01'))
  })

  test('a label that now resolves to another address is not shown as the stored one', async () => {
    const lookup = client(site('at-bev:7', '2025-10-01'))
    const { result } = renderHook(() => useRegisterSite(lookup, stored))
    await waitFor(() => expect(lookup.resolve).toHaveBeenCalled())
    await act(async () => {
      await lookup.resolve.mock.results[0]?.value
      await new Promise((settle) => setTimeout(settle, 0))
    })
    expect(result.current).toBeNull()
  })

  test('a newer release is not quoted for an address checked against an older one', async () => {
    const lookup = client(site('at-bev:42', '2026-04-01'))
    const { result } = renderHook(() => useRegisterSite(lookup, stored))
    await waitFor(() => expect(lookup.resolve).toHaveBeenCalled())
    await act(async () => {
      await lookup.resolve.mock.results[0]?.value
      await new Promise((settle) => setTimeout(settle, 0))
    })
    expect(result.current).toBeNull()
  })
})
