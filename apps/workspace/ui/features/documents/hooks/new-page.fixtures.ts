import { http, HttpResponse } from 'msw'
import type { CreatePageRequest, PageView } from '@/lib/pages/page-wire'

export function createdPage(over: Partial<PageView> = {}): PageView {
  return {
    id: 'page-1',
    title: 'Untitled page',
    icon: null,
    filename: 'Untitled page.md',
    scope: 'project',
    projectId: 'proj-1',
    folderId: null,
    markdown: '\n',
    contentHash: 'h1',
    standing: 'settled',
    draftVersionId: null,
    agentEdit: null,
    held: [],
    mayEdit: true,
    editedAt: '2026-12-23T09:00:00.000Z',
    editedBy: null,
    parent: null,
    siblings: [],
    children: [],
    links: [],
    linksCut: false,
    linkedFrom: [],
    ...over,
  }
}

/** The page route, which answers once `release` is called, or at once without `held`. */
export function pageRoute({ held = false, id = 'page-1' }: { held?: boolean; id?: string } = {}) {
  const asked: CreatePageRequest[] = []
  let release = (): void => undefined
  const gate = held ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve()
  const handler = http.post('/api/pages', async ({ request }) => {
    const wanted = (await request.json()) as CreatePageRequest
    asked.push(wanted)
    await gate
    return HttpResponse.json(
      { page: createdPage({ id, folderId: wanted.folderId ?? null, scope: wanted.scope ?? 'project', projectId: wanted.projectId ?? null }) },
      { status: 201 }
    )
  })
  return { asked, handler, release: () => release() }
}
