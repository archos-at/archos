import { describe, expect, it } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { useCorpusFiles } from './use-corpus-files'

describe('useCorpusFiles', () => {
  it('reads again after a failed read instead of keeping the empty list', async () => {
    let answered = 0
    server.use(
      http.get('/api/knowledge-base', () =>
        ++answered === 1
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({ files: [{ fileName: 'guideline.pdf', state: 'ingested' }] })
      )
    )
    const first = renderHook(() => useCorpusFiles())
    await waitFor(() => expect(answered).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    first.unmount()

    const second = renderHook(() => useCorpusFiles())

    await waitFor(() => expect(second.result.current).toHaveLength(1))
  })
})
