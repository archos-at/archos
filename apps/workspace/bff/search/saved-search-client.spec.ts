import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '@/mocks/server'
import { listSavedSearches } from './saved-search-client'

describe('listSavedSearches', () => {
  it('reads every page of the list', async () => {
    const asked: (string | null)[] = []
    server.use(
      http.get('*/api/search/saved', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor')
        asked.push(cursor)
        return HttpResponse.json(cursor ? { savedSearches: [{ id: 'b' }], nextCursor: null } : { savedSearches: [{ id: 'a' }], nextCursor: 'c2' })
      })
    )
    expect((await listSavedSearches()).map((item) => item.id)).toEqual(['a', 'b'])
    expect(asked).toEqual([null, 'c2'])
  })
})
