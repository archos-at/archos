import type { FileItem } from '@/features/documents/components/project-file-workspace'
import type { SheetRevisionsResponse } from '@/lib/documents/sheet-revisions-wire'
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

function answer(url: string, projectId: string): Response | null {
  const path = new URL(url, window.location.origin).pathname
  const issue = path.includes(NEWER_PLAN.id) ? 'D' : path.includes(OLDER_PLAN.id) ? 'C' : null
  if (!issue || !path.startsWith('/api/documents/')) return null
  const file = planFile(issue)
  const rest = path.slice(`/api/documents/${file.id}`.length)
  if (rest === '') return Response.json({ document: { ...file, projectId, collectionName: null } })
  if (rest === '/status') return Response.json(file)
  if (rest === '/file') return new Response(comparedPlanPdf(issue), { headers: { 'Content-Type': 'application/pdf' } })
  if (rest === '/preview') return Response.json({ url: `/api/documents/${file.id}/file` })
  if (rest === '/annotations') return Response.json({ annotations: [], canAnnotate: true, pilotiWakes: false })
  if (rest === '/revisions') return Response.json({ ...REVISIONS, documentId: file.id })
  if (rest === '/visual-details') return Response.json({ details: [] })
  return null
}

export function installComparedPlansFake(projectId: string): void {
  if (typeof window === 'undefined') return
  const held = window as unknown as { __comparedPlans?: boolean }
  if (held.__comparedPlans) return
  held.__comparedPlans = true
  const before = window.fetch.bind(window)
  window.fetch = async (input, init) => answer(input instanceof Request ? input.url : String(input), projectId) ?? before(input, init)
}
