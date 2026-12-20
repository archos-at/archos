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
      dataSourcesPanelTab: 'connections',
      enabledDataSourceIds: [],
      theme: 'system',
      availableDataSources: null,
      knowledgeLayerAvailable: false,
      sourceCatalog: { phase: 'unknown' },
      activeSourcePreset: null,
    })
  })

  describe('applySourcePreset', () => {
    test('a manual per-source toggle leaves the preset behind', () => {
      useLayoutStore.getState().applySourcePreset('law', ['ris'])

      useLayoutStore.getState().toggleDataSource('web_search')

      expect(useLayoutStore.getState().activeSourcePreset).toBeNull()
      expect(useLayoutStore.getState().enabledDataSourceIds).toEqual(['ris', 'web_search'])
    })

    test('a manual bulk selection leaves the preset behind', () => {
      useLayoutStore.getState().applySourcePreset('law', ['ris'])

      useLayoutStore.getState().setEnabledDataSources([])

      expect(useLayoutStore.getState().activeSourcePreset).toBeNull()
      expect(useLayoutStore.getState().enabledDataSourceIds).toEqual([])
    })
  })

  describe('fetchDataSources', () => {
    test('walks the source catalog from unknown through loading to ready', async () => {
      expect(useLayoutStore.getState().sourceCatalog).toEqual({ phase: 'unknown' })
      let resolve: (value: unknown) => void = () => undefined
      mockGetDataSources.mockReturnValueOnce(new Promise((r) => (resolve = r)))
      const fetching = useLayoutStore.getState().fetchDataSources('token-1')
      expect(useLayoutStore.getState().sourceCatalog).toEqual({ phase: 'loading' })
      resolve({ data_sources: [], knowledge_layer: false, vlm_available: false })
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
        vlm_available: false,
      })

      await useLayoutStore.getState().fetchDataSources('token-1')

      expect(useLayoutStore.getState().enabledDataSourceIds).toEqual([
        'web_search',
        'knowledge_base',
      ])
      expect(useLayoutStore.getState().knowledgeLayerAvailable).toBe(true)
    })

    test('a fresh fetch clears any active source preset (all sources re-enabled)', async () => {
      useLayoutStore.getState().applySourcePreset('law', ['ris'])
      mockGetDataSources.mockResolvedValueOnce({
        data_sources: [
          { id: 'web_search', name: 'Web Search', requires_auth: false },
          { id: 'ris', name: 'RIS', requires_auth: false },
        ],
        knowledge_layer: true,
        vlm_available: false,
      })

      await useLayoutStore.getState().fetchDataSources('token-1')

      expect(useLayoutStore.getState().activeSourcePreset).toBeNull()
      expect(useLayoutStore.getState().enabledDataSourceIds).toEqual(['web_search', 'ris'])
    })
  })
})
