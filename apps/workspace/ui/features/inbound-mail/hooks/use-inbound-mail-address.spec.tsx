import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@/test-utils'
import { ADDRESS_VARIANTS, PROJECT_ID, fixtureAddressClient } from '@/app/dev/inbound-mail/fixtures'
import { useInboundMailAddress } from './use-inbound-mail-address'

describe('reading the project’s mail address again', () => {
  it('keeps the address it knows when the second read fails', async () => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.manager)
    const { result } = renderHook(() => useInboundMailAddress(PROJECT_ID, true, client))
    await waitFor(() => expect(result.current.state.kind).toBe('ready'))
    vi.spyOn(client, 'get').mockRejectedValue(new Error('offline'))
    await act(() => result.current.reload())
    expect(result.current.state).toEqual({ kind: 'ready', address: ADDRESS_VARIANTS.manager })
  })

  it('says the first read failed, for there is nothing to keep', async () => {
    const client = fixtureAddressClient('error')
    const { result } = renderHook(() => useInboundMailAddress(PROJECT_ID, true, client))
    await waitFor(() => expect(result.current.state.kind).toBe('error'))
  })
})
