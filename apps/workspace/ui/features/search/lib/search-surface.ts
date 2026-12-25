import type { SearchScopeQuery } from '@/lib/search/search-wire'
import type { SearchUrlState } from './search-url'

export type SearchSurface =
  | { kind: 'office' }
  | { kind: 'project'; projectId: string; folderId?: string | null }
  | { kind: 'office_shelf'; folderId?: string | null }
  | { kind: 'personal'; folderId?: string | null }

export function surfaceScope(surface: SearchSurface, state: Pick<SearchUrlState, 'projectId'>): SearchScopeQuery {
  switch (surface.kind) {
    case 'office':
      return state.projectId ? { scope: 'project', projectId: state.projectId } : { scope: 'office_and_own' }
    case 'project':
      return { scope: 'project', projectId: surface.projectId, ...(surface.folderId ? { folderId: surface.folderId } : {}) }
    case 'office_shelf':
    case 'personal':
      return { scope: surface.kind, ...(surface.folderId ? { folderId: surface.folderId } : {}) }
  }
}

export function projectFromSavedScope(surface: SearchSurface, scope: SearchScopeQuery): string | null {
  return surface.kind === 'office' && scope.scope === 'project' && scope.projectId ? scope.projectId : null
}
