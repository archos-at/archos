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

type ScopeKind = NonNullable<SearchScopeQuery['scope']>

export const scopeKind = (scope: SearchScopeQuery): ScopeKind => scope.scope ?? (scope.projectId ? 'project' : 'office')

export function projectFromSavedScope(surface: SearchSurface, scope: SearchScopeQuery): string | null {
  return surface.kind === 'office' && scopeKind(scope) === 'project' ? (scope.projectId ?? null) : null
}

export function savedScopeRunsOn(surface: SearchSurface, scope: SearchScopeQuery): boolean {
  const kind = scopeKind(scope)
  if (surface.kind === 'office') return kind === 'office' || kind === 'office_and_own' || (kind === 'project' && !scope.folderId)
  if (kind !== surface.kind || (scope.folderId ?? null) !== (surface.folderId ?? null)) return false
  return surface.kind !== 'project' || surface.projectId === scope.projectId
}
