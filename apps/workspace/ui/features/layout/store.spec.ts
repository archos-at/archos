/**
 * @vitest-environment node
 */
import { describe, test, expect, beforeEach, vi } from 'vitest'
import { useLayoutStore } from './store'

const mockGetDataSources = vi.hoisted(() => vi.fn())

vi.mock('@/adapters/api', () => ({
  createDataSourcesClient: vi.fn(() => ({
    getDataSources: mockGetDataSources,
  })),
}))

describe('useLayoutStore', () => {
  beforeEach(() => {
    mockGetDataSources.mockReset()
    useLayoutStore.setState({
      isSessionsPanelOpen: false,
      enabledDataSourceIds: [],
      theme: 'system',
      availableDataSources: null,
      knowledgeLayerAvailable: false,
      sourceCatalog: { phase: 'unknown' },
    })
  })

  describe('fetchDataSources', () => {
    test('walks the source catalog from unknown through loading to ready', async () => {
      expect(useLayoutStore.getState().sourceCatalog).toEqual({ phase: 'unknown' })
      let resolve: (value: unknown) => void = () => undefined
      mockGetDataSources.mockReturnValueOnce(new Promise((r) => (resolve = r)))
      const fetching = useLayoutStore.getState().fetchDataSources('token-1')
      expect(useLayoutStore.getState().sourceCatalog).toEqual({ phase: 'loading' })
      resolve({ data_sources: [], knowledge_layer: false })
      await fetching
      expect(useLayoutStore.getState().sourceCatalog).toEqual({ phase: 'ready' })
    })

    test('ends the source catalog in failed with the reason', async () => {
      mockGetDataSources.mockRejectedValueOnce(new Error('backend down'))
      await useLayoutStore.getState().fetchDataSources('token-1')
      expect(useLayoutStore.getState().sourceCatalog).toEqual({ phase: 'failed', error: 'backend down' })
    })

    test('enables all returned sources by default', async () => {
      mockGetDataSources.mockResolvedValueOnce({
        data_sources: [
          { id: 'web_search', name: 'Web Search', requires_auth: false },
          { id: 'knowledge_base', name: 'Knowledge Base', requires_auth: true },
        ],
        knowledge_layer: true,
      })

      await useLayoutStore.getState().fetchDataSources('token-1')

      expect(useLayoutStore.getState().enabledDataSourceIds).toEqual([
        'web_search',
        'knowledge_base',
      ])
      expect(useLayoutStore.getState().knowledgeLayerAvailable).toBe(true)
    })
  })
})
