export interface DataSourceFromAPI {
  id: string
  name: string
  description?: string
  category?: 'web' | 'enterprise' | 'storage' | 'collaboration'
  default_enabled?: boolean
  requires_auth?: boolean
}

export interface DataSourcesResponse {
  data_sources: DataSourceFromAPI[]
  knowledge_layer: boolean
}

async function handleApiError(response: Response, context: string): Promise<never> {
  const error = await response.json().catch(() => ({}))
  throw new Error(error?.error?.message || `${context}: ${response.statusText}`)
}

export const createDataSourcesClient = () => ({
  async getDataSources(signal?: AbortSignal): Promise<DataSourcesResponse> {
    const response = await fetch('/api/v1/data_sources', {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      signal,
    })

    if (!response.ok) {
      await handleApiError(response, 'Failed to fetch data sources')
    }

    const data = (await response.json()) as { data_sources?: DataSourceFromAPI[] }
    const rawDataSources = data.data_sources ?? []

    const hasKnowledgeLayer = rawDataSources.some((source) => source.id === 'knowledge_layer')

    const filteredDataSources = rawDataSources.filter((source) => source.id !== 'knowledge_layer')

    return {
      data_sources: filteredDataSources,
      knowledge_layer: hasKnowledgeLayer,
    }
  },
})
