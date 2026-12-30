import { withDocumentLocus } from '@/features/documents/lib/document-locus'
import { BACK_PARAM, reviewFilesHref, withBack, withReviewBack } from '@/features/documents/lib/open-review'
import { PERSONAL_SHELF_PATH } from '@/components/shell/rail-mode'
import { appReturnPath } from '@/lib/utils/same-origin-path'
import { documentHref } from '@/features/uploads/lib/upload-summary'
import { decisionHref } from '@/lib/project-decisions/href'
import { pageForReader } from '@/lib/documents/text-file-name'
import type { SavedSearchView } from '@/lib/search/saved-search-client'
import type { SavedSearchDisplay } from '@/lib/search/saved-search-wire'
import {
  searchShelfOf,
  type AnnotationHit,
  type ConversationHit,
  type DocumentHit,
  type FolderHit,
  type ProjectHit,
  type SearchBody,
  type SearchHit,
  type SearchKind,
  type SearchScopeQuery,
  type SearchShelf,
} from '@/lib/search/search-wire'
import { SHELF_SEARCH_MODE, SHELF_SEARCH_MODE_PARAM } from '../hooks/use-shelf-search-mode'
import { scopeKind } from './search-surface'
import { EMPTY_SEARCH_STATE, fromSearchBody, withOlderRevisions, writeSearchParams } from './search-url'
import { withSearchWithin } from './search-within'

function shelfBase(shelf: SearchShelf, projectId: string | null): string {
  if (shelf === 'project' && projectId) return `/app/projects/${encodeURIComponent(projectId)}/files`
  if (shelf === 'personal') return PERSONAL_SHELF_PATH
  return '/app/office-shelf'
}

export interface HitReturn {
  back?: string | null
}

export function documentReviewHitHref(hit: Pick<DocumentHit, 'id' | 'shelf' | 'projectId'>, { back }: HitReturn = {}): string {
  const target = { documentId: hit.id }
  if (hit.shelf === 'project' && hit.projectId) return reviewFilesHref(hit.projectId, target, { back })
  return withReviewBack(`${shelfBase(hit.shelf, null)}?doc=${encodeURIComponent(hit.id)}&review=1`, back)
}

export const SEARCH_PAGE_PATH = '/app/search'

const isSearchPagePath = (pathname: string): boolean => pathname === SEARCH_PAGE_PATH

export function searchReturnPath(pathname: string, search: string): string {
  const params = new URLSearchParams(search)
  if (!isSearchPagePath(pathname)) params.delete(BACK_PARAM)
  const query = params.toString()
  return query ? `${pathname}?${query}` : pathname
}

export function documentHitHref(
  hit: Pick<DocumentHit, 'id' | 'shelf' | 'projectId'> & Partial<Pick<DocumentHit, 'passage' | 'filename'>>,
  { back }: HitReturn = {}
): string {
  const href = documentHref({ scope: hit.shelf, projectId: hit.projectId }, hit.id) ?? `/app/office-shelf?doc=${encodeURIComponent(hit.id)}`
  const at = hit.passage ? withDocumentLocus(href, { page: pageForReader(hit.filename, hit.passage.page) ?? null, highlight: hit.passage.text }) : href
  return withBack(at, back)
}

export function documentLinkHref(hit: Pick<DocumentHit, 'id' | 'shelf' | 'projectId'>, origin: string): string {
  return new URL(documentHitHref({ id: hit.id, shelf: hit.shelf, projectId: hit.projectId }), origin).toString()
}

export function documentFolderHref(hit: Pick<DocumentHit, 'shelf' | 'projectId' | 'folderId'>): string {
  if (hit.folderId) return folderHitHref({ id: hit.folderId, shelf: hit.shelf, projectId: hit.projectId })
  return shelfBase(hit.shelf, hit.projectId)
}

export function annotationHitHref(
  hit: Pick<AnnotationHit, 'id' | 'documentId' | 'projectId'> & Partial<Pick<AnnotationHit, 'shelf'>>,
  { back }: HitReturn = {}
): string {
  const target = { documentId: hit.documentId, annotationId: hit.id }
  if (hit.projectId) return reviewFilesHref(hit.projectId, target, { back })
  const href = `${shelfBase(hit.shelf ?? 'office_shelf', null)}?doc=${encodeURIComponent(hit.documentId)}&review=1&mark=${encodeURIComponent(hit.id)}`
  return withReviewBack(href, back)
}

export function folderHitHref(hit: Pick<FolderHit, 'id' | 'shelf' | 'projectId'>): string {
  return `${shelfBase(hit.shelf, hit.projectId)}?folder=${encodeURIComponent(hit.id)}`
}

export function projectHitHref(hit: Pick<ProjectHit, 'id'>): string {
  return `/app/projects/${encodeURIComponent(hit.id)}/chat`
}

export function conversationHitHref(hit: Pick<ConversationHit, 'id' | 'projectId' | 'messageId'>): string {
  const message = hit.messageId ? `#message-${encodeURIComponent(hit.messageId)}` : ''
  const session = `?session=${encodeURIComponent(hit.id)}${message}`
  return hit.projectId ? `/app/projects/${encodeURIComponent(hit.projectId)}/chat${session}` : `/app/chat${session}`
}

export function searchPageHref(
  text: string,
  projectId: string | null = null,
  kinds: readonly SearchKind[] | null = null,
  olderRevisions = false,
  nearProjectId: string | null = null
): string {
  const state = withOlderRevisions({ ...EMPTY_SEARCH_STATE, text, projectId, kinds: kinds ? [...kinds] : null, nearProjectId }, olderRevisions)
  const query = writeSearchParams(state).toString()
  return query ? `/app/search?${query}` : '/app/search'
}

export function searchPageBack(search: Pick<URLSearchParams, 'get'> | null | undefined): string | null {
  const back = appReturnPath(search?.get(BACK_PARAM))
  return back && !isSearchPagePath(back.split('?')[0]) ? back : null
}

export function withSearchOrigin(href: string, from: Pick<Location, 'pathname' | 'search'>): string {
  if (!isSearchPagePath(href.split('?')[0])) return href
  const origin = isSearchPagePath(from.pathname)
    ? searchPageBack(new URLSearchParams(from.search))
    : appReturnPath(`${from.pathname}${from.search}`)
  return withBack(href, origin)
}

export function searchHref(scope: SearchScopeQuery, body: SearchBody, display?: SavedSearchDisplay): string {
  const kind = scopeKind(scope)
  const projectId = kind === 'project' ? (scope.projectId ?? null) : null
  if (kind === 'office_shelf' || kind === 'personal' || (projectId && scope.folderId)) {
    const params = writeSearchParams(fromSearchBody(body, null, display))
    params.set(SHELF_SEARCH_MODE_PARAM, SHELF_SEARCH_MODE)
    if (scope.folderId) {
      params.set('folder', scope.folderId)
      withSearchWithin(params, 'folder')
    }
    return `${shelfBase(searchShelfOf(kind), projectId)}?${params.toString()}`
  }
  const query = writeSearchParams(fromSearchBody(body, projectId, display)).toString()
  return query ? `/app/search?${query}` : '/app/search'
}

export function savedSearchHref(item: Pick<SavedSearchView, 'scope' | 'query' | 'display'>): string {
  return searchHref(item.scope, item.query, item.display)
}

export function hitHref(hit: SearchHit, from: HitReturn = {}): string {
  switch (hit.kind) {
    case 'document':
      return documentHitHref(hit, from)
    case 'decision':
      return decisionHref(hit.projectId, hit)
    case 'annotation':
      return annotationHitHref(hit, from)
    case 'folder':
      return folderHitHref(hit)
    case 'project':
      return projectHitHref(hit)
    case 'conversation':
      return conversationHitHref(hit)
  }
}
