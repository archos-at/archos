import type { FileItem, FolderItem } from '@/features/documents/components/project-file-workspace'
import { documentReadFamily } from '@/lib/documents/document-status'
import type { DocumentFindingsResponse } from '@/lib/documents/findings-wire'
import type { ShelfFolderTally } from '@/lib/documents/shelf-summary-types'
import { SUGGESTED_SCREENING_POLICY } from '@/lib/upload-screening/policy'
import { documentSearchAnswer, fileSearchHit } from '@/test-utils/search-answers'

export interface PreviewProject {
  id: string
  files: readonly FileItem[]
  folders: readonly FolderItem[]
  findings: DocumentFindingsResponse | null
}

const json = (body: unknown, status = 200): Response => Response.json(body, { status })

const levelOf = (param: string | null): string | null | undefined => (param === null ? undefined : param === 'root' ? null : param)

function underFolder(folders: readonly FolderItem[], folderId: string): ReadonlySet<string | null> {
  const inside = new Set<string | null>([folderId])
  for (let size = 0; size !== inside.size; ) {
    size = inside.size
    for (const folder of folders) if (inside.has(folder.parentId)) inside.add(folder.id)
  }
  return inside
}

function documentsPage({ files, folders }: PreviewProject, params: URLSearchParams): FileItem[] {
  const folderId = levelOf(params.get('folderId'))
  const q = params.get('q')?.toLocaleLowerCase('de')
  const levels = folderId && params.get('subtree') === 'true' ? underFolder(folders, folderId) : new Set([folderId])
  const rows = files.filter(
    (file) => (folderId === undefined || levels.has(file.folderId)) && (!q || file.filename.toLocaleLowerCase('de').includes(q))
  )
  const sign = params.get('dir') === 'desc' ? -1 : 1
  const by = {
    name: (a: FileItem, b: FileItem) => a.filename.localeCompare(b.filename, 'de', { numeric: true }),
    size: (a: FileItem, b: FileItem) => (a.fileSize ?? 0) - (b.fileSize ?? 0),
    added: (a: FileItem, b: FileItem) => a.createdAt.localeCompare(b.createdAt),
    edited: (a: FileItem, b: FileItem) => (a.editedAt ?? a.createdAt).localeCompare(b.editedAt ?? b.createdAt),
  }
  return rows.sort((a, b) => sign * by[(params.get('sort') ?? 'name') as keyof typeof by](a, b))
}

function summary({ files, folders }: PreviewProject) {
  const tally = (folderId: string | null): ShelfFolderTally => {
    const inside = files.filter((file) => file.folderId === folderId)
    const counts = { readable: 0, reading: 0, failed: 0, held: 0, unindexed: 0 }
    for (const file of inside) counts[documentReadFamily(file.status)] += 1
    return { folderId, total: inside.length, latest: inside[0]?.createdAt ?? null, ...counts }
  }
  const failed = files.filter((file) => documentReadFamily(file.status) === 'failed')
  return {
    folders: [null, ...folders.map((folder) => folder.id)].map(tally),
    failed: failed.map((file) => ({ id: file.id, folderId: file.folderId })),
    failedTruncated: false,
  }
}

function answer(project: PreviewProject, url: URL): Response | null {
  const path = url.pathname
  const ofProject = `/api/projects/${project.id}`
  if (path === '/api/organization/upload-screening') {
    return json({ policy: { ...SUGGESTED_SCREENING_POLICY, enabled: false }, suggested: false, suggestion: SUGGESTED_SCREENING_POLICY })
  }
  if (path === '/api/documents/name-matches') return json({ documents: [] })
  if (path === '/api/documents/revision-candidates') return json({ candidates: [] })
  if (path.startsWith('/api/upload-batches')) return json({ ok: true })
  if (path === `${ofProject}/folders`) return json({ folders: project.folders, rootAccess: 'write' })
  if (path === `${ofProject}/document-findings`) return project.findings ? json(project.findings) : json({ error: 'Not found' }, 404)
  if (url.searchParams.get('projectId') !== project.id) return null
  if (path === '/api/documents/summary') return json(summary(project))
  if (path === '/api/documents') return json({ documents: documentsPage(project, url.searchParams), nextCursor: null, collectionName: project.id })
  if (path === '/api/search') return json(documentSearchAnswer(project.files.slice(0, 3).map((file) => fileSearchHit(file))))
  return null
}

export function serveProject(project: PreviewProject): () => void {
  const realFetch = window.fetch
  const realRequest = window.XMLHttpRequest
  class HalfSentUpload extends XMLHttpRequest {
    #upload = false
    override open(method: string, url: string | URL, async = true): void {
      this.#upload = String(url).endsWith('/upload')
      super.open(method, url, async)
    }
    override send(body?: Document | XMLHttpRequestBodyInit | null): void {
      if (!this.#upload) return super.send(body)
      const file = body instanceof FormData ? body.get('file') : null
      const total = file instanceof File ? file.size : 1
      setTimeout(() => this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: total * 0.6, total })))
    }
  }
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin)
    return answer(project, url) ?? realFetch(input, init)
  }
  window.XMLHttpRequest = HalfSentUpload
  return () => {
    window.fetch = realFetch
    window.XMLHttpRequest = realRequest
  }
}
