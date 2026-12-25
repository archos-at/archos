import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'
import type { LayoutState, LayoutStore, ThemeMode } from './types'
import { createDataSourcesClient } from '@/adapters/api'

const initialState: LayoutState = {
  isSessionsPanelOpen: false,
  enabledDataSourceIds: [], // Start empty, populated when data sources are fetched
  theme: 'system',
  showTechnicalReasoning: false,
  availableDataSources: null,
  knowledgeLayerAvailable: false, // Default to false until API confirms availability
  sourceCatalog: { phase: 'unknown' },
}

export const useLayoutStore = create<LayoutStore>()(
  devtools(
    persist(
      (set) => ({
        ...initialState,

      setSessionsPanelOpen: (open: boolean) =>
        set({ isSessionsPanelOpen: open }, false, 'setSessionsPanelOpen'),

      setEnabledDataSources: (ids: string[]) =>
        set({ enabledDataSourceIds: ids }, false, 'setEnabledDataSources'),

      setTheme: (theme: ThemeMode) => set({ theme }, false, 'setTheme'),


      setShowTechnicalReasoning: (on: boolean) =>
        set({ showTechnicalReasoning: on }, false, 'setShowTechnicalReasoning'),

      fetchDataSources: async (authToken?: string) => {
        set({ sourceCatalog: { phase: 'loading' } }, false, 'fetchDataSources/start')

        try {
          const client = createDataSourcesClient({ authToken })
          const response = await client.getDataSources()

          const enabledIds = response.data_sources.map((source) => source.id)

          set(
            {
              availableDataSources: response.data_sources,
              knowledgeLayerAvailable: response.knowledge_layer,
              enabledDataSourceIds: enabledIds,
              sourceCatalog: { phase: 'ready' },
            },
            false,
            'fetchDataSources/success'
          )
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Failed to fetch data sources'
          set(
            { sourceCatalog: { phase: 'failed', error: errorMessage } },
            false,
            'fetchDataSources/error'
          )
        }
      },
    }),
      {
        name: 'layout',
        partialize: (state) => ({
          theme: state.theme,
          showTechnicalReasoning: state.showTechnicalReasoning,
        }),
      }
    ),
    { name: 'LayoutStore' }
  )
)
