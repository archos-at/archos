import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SEARCH_FIXTURE_RESPONSE } from '@/app/dev/_fixtures/search'
import { capturePosthog } from '@/lib/analytics/posthog'
import { useDocumentReference } from './use-document-reference'

vi.mock('../lib/search-client', () => ({ postSearch: vi.fn().mockImplementation(async () => SEARCH_FIXTURE_RESPONSE) }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))

describe('a document picked in the composer', () => {
  beforeEach(() => vi.mocked(capturePosthog).mockClear())

  it('is counted as the composer’s own search, with the document that was picked', async () => {
    const onPick = vi.fn()
    const { result } = renderHook(() =>
      useDocumentReference({ text: '#Brand', enabled: true, scope: { scope: 'office' }, onReplaceText: () => {}, onPick })
    )
    act(() => result.current.syncQuery('#Brand', '#Brand'.length))
    await waitFor(() => expect(result.current.search.response).not.toBeNull())
    const hit = SEARCH_FIXTURE_RESPONSE.sections.document!.hits[1]!
    act(() => result.current.select(hit))

    expect(onPick).toHaveBeenCalledWith(hit)
    expect(vi.mocked(capturePosthog).mock.calls.map(([event, properties]) => [event, properties?.surface, properties?.rank])).toEqual([
      ['search_issued', 'composer', undefined],
      ['search_result_opened', 'composer', 2],
    ])
  })
})
