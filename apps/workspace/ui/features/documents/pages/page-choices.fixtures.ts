import { http, HttpResponse } from 'msw'
import { openedOwner, recentOpenedKey, type OpenedEntry } from '@/features/search/found-documents'
import type { DocumentHit, SearchBody } from '@/lib/search/search-wire'

export const READER = { user: { id: 'reader-1' }, organizationId: 'org-1' }

export const pageId = (digit: number): string => `${String(digit).repeat(8)}-1111-4111-8111-111111111111`

export const pageHit = (digit: number, name: string, over: Partial<DocumentHit> = {}): DocumentHit =>
  ({
    kind: 'document',
    id: pageId(digit),
    name: `${name}.md`,
    filename: `${name}.md`,
    contentType: 'text/markdown',
    isPage: true,
    shelf: 'project',
    projectId: 'proj-1',
    projectName: 'Haus am Hang',
    uploadedAt: `2026-12-0${digit}T08:00:00.000Z`,
    matchedOn: ['name'],
    ...over,
  }) as DocumentHit

export function rememberPages(...pages: readonly (readonly [digit: number, title: string])[]): void {
  const opened = pages.map(
    ([digit, title]): OpenedEntry => ({
      kind: 'document',
      title,
      projectName: 'Haus am Hang',
      folderName: null,
      officeShelf: false,
      href: `/app/projects/proj-1/files?doc=${pageId(digit)}`,
      page: true,
    })
  )
  window.localStorage.setItem(recentOpenedKey(openedOwner(READER.organizationId, READER.user.id)), JSON.stringify(opened))
}

export interface AskedSearch {
  scope: string
  body: SearchBody
}

/** The search, answering each scope with the pages `find` names for the words. */
export function searchRoute(find: (asked: AskedSearch) => DocumentHit[] | Promise<DocumentHit[]>) {
  const asked: AskedSearch[] = []
  const handler = http.post('/api/search', async ({ request }) => {
    const question = { scope: new URL(request.url).searchParams.get('scope') ?? 'office', body: (await request.json()) as SearchBody }
    asked.push(question)
    const hits = await find(question)
    return HttpResponse.json({ sections: { document: { hits, total: hits.length } }, facets: null, building: [] })
  })
  return { asked, handler }
}
