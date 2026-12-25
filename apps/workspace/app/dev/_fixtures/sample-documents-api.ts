import type { FileItem } from '@/features/documents/components/project-file-workspace'
import type { SheetRevisionsResponse } from '@/lib/documents/sheet-revisions-wire'
import { SAMPLE_SOURCES, sampleSources, sampleSourcePdf, type SampleSource } from './sourced-files'
import { comparedPlanPdf, NEWER_PLAN, OLDER_PLAN, type PlanIssue } from './compared-floor-plan'

const planFile = (issue: PlanIssue): FileItem => ({
  ...(issue === 'D' ? NEWER_PLAN : OLDER_PLAN),
  displayName: null,
  fileSize: 412_000,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: issue === 'D' ? '2026-12-07T09:00:00Z' : '2026-11-10T09:00:00Z',
  errorMessage: null,
  summary: 'Grundriss des 2. Obergeschosses im Maßstab 1:100 mit vier Wohnungen, Gang und Stiege.',
  pageCount: 1,
  chunkCount: 3,
  contentTypes: ['drawing', 'text'],
  tags: ['Grundriss'],
  topics: null,
  capture: null,
  revision: {
    supersededBy: issue === 'C' ? NEWER_PLAN : null,
    supersedes: issue === 'D' ? [OLDER_PLAN] : [],
    suggestion: null,
    changeSummary: null,
  },
})

const REVISIONS: SheetRevisionsResponse = {
  documentId: NEWER_PLAN.id,
  revisions: [
    {
      versionId: 'v-d',
      number: 1,
      current: true,
      titleBlock: { code: 'D', issuedOn: null },
      uploadedBy: 'u-1',
      uploadedByName: 'Miriam Hofer',
      uploadedAt: '2026-12-07T09:00:00Z',
      currentFrom: '2026-12-07T09:00:00Z',
      note: null,
      review: null,
      brought: { changes: 0, correctionsDone: 0 },
    },
  ],
  nextCursor: null,
}

const sourceFile = ({ id, fileName, pages }: SampleSource): FileItem => ({
  ...planFile('D'),
  id,
  filename: fileName,
  summary: null,
  pageCount: pages,
  contentTypes: ['text'],
  tags: [],
  revision: null,
})

interface SampleDocument {
  file: FileItem
  pdf: () => Uint8Array<ArrayBuffer>
}

const DOCUMENTS: readonly SampleDocument[] = [
  { file: planFile('D'), pdf: () => comparedPlanPdf('D') },
  { file: planFile('C'), pdf: () => comparedPlanPdf('C') },
  ...sampleSources.filter(({ id }) => id !== SAMPLE_SOURCES.hygiene.id).map((source) => ({ file: sourceFile(source), pdf: () => sampleSourcePdf(source) })),
]

const namesIn = (init: RequestInit | undefined, field: 'ids' | 'names'): readonly string[] => {
  const body: Record<string, unknown> = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
  return body.projectId && Array.isArray(body[field]) ? body[field] : []
}

function answer(url: string, projectId: string, init: RequestInit | undefined): Response | null {
  const path = new URL(url, window.location.origin).pathname
  const wire = (file: FileItem): Record<string, unknown> => ({ ...file, projectId, collectionName: null })
  if (path === '/api/documents/by-id') {
    const ids = namesIn(init, 'ids')
    return Response.json({ documents: DOCUMENTS.filter(({ file }) => ids.includes(file.id)).map(({ file }) => wire(file)) })
  }
  if (path === '/api/documents/by-name') {
    const names = namesIn(init, 'names')
    return Response.json({ documents: DOCUMENTS.filter(({ file }) => names.includes(file.filename)).map(({ file }) => wire(file)) })
  }
  if (path === '/api/knowledge-base') return Response.json({ files: [{ fileName: SAMPLE_SOURCES.hygiene.fileName }] })
  if (path.startsWith('/api/knowledge-base/documents/')) return new Response(sampleSourcePdf(SAMPLE_SOURCES.hygiene), { headers: { 'Content-Type': 'application/pdf' } })
  const found = DOCUMENTS.find(({ file }) => path.startsWith(`/api/documents/${file.id}`))
  if (!found) return null
  const { file, pdf } = found
  const rest = path.slice(`/api/documents/${file.id}`.length)
  if (rest === '') return Response.json({ document: wire(file) })
  if (rest === '/status') return Response.json(file)
  if (rest === '/file') return new Response(pdf(), { headers: { 'Content-Type': 'application/pdf' } })
  if (rest === '/preview') return Response.json({ url: `/api/documents/${file.id}/file` })
  if (rest === '/annotations') return Response.json({ annotations: [], canAnnotate: true, pilotiWakes: false })
  if (rest === '/revisions') return Response.json({ ...REVISIONS, documentId: file.id })
  if (rest === '/visual-details') return Response.json({ details: [] })
  return null
}

export function installSampleDocumentsFake(projectId: string): void {
  if (typeof window === 'undefined') return
  const held = window as unknown as { __sampleDocuments?: boolean }
  if (held.__sampleDocuments) return
  held.__sampleDocuments = true
  const before = window.fetch.bind(window)
  window.fetch = async (input, init) => answer(input instanceof Request ? input.url : String(input), projectId, init) ?? before(input, init)
}
