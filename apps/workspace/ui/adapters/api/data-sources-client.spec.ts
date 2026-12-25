/**
 * @vitest-environment node
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { createDataSourcesClient } from './data-sources-client'

describe('createDataSourcesClient', () => {
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn()
    global.fetch = mockFetch as typeof fetch
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('getDataSources', () => {
    test('detects knowledge_layer availability', async () => {
      const mockDataSources = [
        { id: 'web', name: 'Web Search' },
        { id: 'knowledge_layer', name: 'Knowledge Layer' },
      ]

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ data_sources: mockDataSources }),
      })

      const client = createDataSourcesClient()
      const result = await client.getDataSources()

      expect(result.knowledge_layer).toBe(true)
      expect(result.data_sources).not.toContainEqual(
        expect.objectContaining({ id: 'knowledge_layer' })
      )
    })

    test('handles API error with error message', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        statusText: 'Internal Server Error',
        json: () => Promise.resolve({ error: { message: 'Database connection failed' } }),
      })

      const client = createDataSourcesClient()

      await expect(client.getDataSources()).rejects.toThrow('Database connection failed')
    })

    test('handles API error with invalid JSON', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        statusText: 'Internal Server Error',
        json: () => Promise.reject(new Error('Invalid JSON')),
      })

      const client = createDataSourcesClient()

      await expect(client.getDataSources()).rejects.toThrow(
        'Failed to fetch data sources: Internal Server Error'
      )
    })
  })
})
