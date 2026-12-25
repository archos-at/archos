import type { DataSourceFromAPI } from '@/adapters/api/data-sources-client'


export type ThemeMode = 'light' | 'dark' | 'system'

export type SourceCatalog =
  | { phase: 'unknown' }
  | { phase: 'loading' }
  | { phase: 'ready' }
  | { phase: 'failed'; error: string }

export interface LayoutState {
  isSessionsPanelOpen: boolean
  enabledDataSourceIds: string[]
  theme: ThemeMode
  availableDataSources: DataSourceFromAPI[] | null
  knowledgeLayerAvailable: boolean
  sourceCatalog: SourceCatalog
  showTechnicalReasoning: boolean
}

export interface LayoutActions {
  setSessionsPanelOpen: (open: boolean) => void
  setEnabledDataSources: (ids: string[]) => void
  setTheme: (theme: ThemeMode) => void
  setShowTechnicalReasoning: (on: boolean) => void
  fetchDataSources: () => Promise<void>
}

export type LayoutStore = LayoutState & LayoutActions

export interface Session {
  id: string
  title: string
  date: Date
  hasCompletedReport?: boolean
  contentLocked?: boolean
  temporary?: boolean
  startedByAgent?: boolean
  activity?: 'working' | 'waiting' | 'answered' | 'failed' | null
}
