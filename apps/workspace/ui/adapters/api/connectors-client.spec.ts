import { afterEach, expect, test, vi } from 'vitest'
import { searchDirectory } from './connectors-client'

const asked = vi.fn<(path: string) => void>()

afterEach(() => {
  vi.unstubAllGlobals()
  asked.mockClear()
})

test.each([
  [{}, '/api/connectors/directory'],
  [{ query: '', offset: 0 }, '/api/connectors/directory'],
  [{ query: 'plan & kosten', offset: 24 }, '/api/connectors/directory?query=plan+%26+kosten&offset=24'],
])('the directory is asked for %o', async (query, path) => {
  const directory = { entries: [], more: false, readAt: null }
  vi.stubGlobal('fetch', async (url: string) => {
    asked(url)
    return Response.json(directory)
  })

  expect(await searchDirectory(query)).toEqual(directory)
  expect(asked.mock.calls).toEqual([[path]])
})
