import { afterEach, expect, test, vi } from 'vitest'
import { removeConnector, searchDirectory } from './connectors-client'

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

test('a connector that is gone already counts as removed, any other refusal does not', async () => {
  vi.stubGlobal('fetch', async () => Response.json({}, { status: 404 }))
  await expect(removeConnector('c-1')).resolves.toBeUndefined()

  vi.stubGlobal('fetch', async () => Response.json({}, { status: 403 }))
  await expect(removeConnector('c-1')).rejects.toMatchObject({ status: 403 })
})
