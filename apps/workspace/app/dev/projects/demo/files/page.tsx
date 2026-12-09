'use client'

import type { JSX } from 'react'
import * as React from 'react'
import { notFound } from 'next/navigation'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { ProjectFileWorkspace } from '@/features/documents/components/project-file-workspace'
import type { DocumentWireRow } from '@/features/documents/lib/file-item'
import type { MailImportView } from '@/lib/mail-import/types'
import { PRODUCT_NAME } from '@/lib/brand'

const row = (id: string, filename: string, summary: string, extra: Partial<DocumentWireRow> = {}): DocumentWireRow => ({
  id,
  filename,
  displayName: null,
  fileSize: 108_000,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: new Date(Date.now() - 15 * 86_400_000).toISOString(),
  errorMessage: null,
  summary,
  pageCount: 2,
  chunkCount: 4,
  contentTypes: ['text'],
  tags: null,
  topics: null,
  capture: null,
  ...extra,
})

const DEMO_PROJECT = 'demo'

const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()
const unread = query.get('unread') === '1'
const mail = query.get('mail')

const MAIL_PART = 32 * 1024 * 1024

const mailImport = (overrides: Partial<MailImportView>): MailImportView => ({
  id: 'imp-running',
  filename: 'Korrespondenz Behörden.pst',
  sizeBytes: 1_850_000_000,
  status: 'importing',
  startedBy: { userId: 'u1', email: null },
  ownedByViewer: true,
  cancellable: true,
  folderId: null,
  totalItems: 2_904,
  processedItems: 1_137,
  mailsFiled: 1_090,
  filesFiled: 812,
  itemsSkipped: 0,
  filesSkipped: 0,
  threadsCreated: 64,
  threadsAppended: 3,
  alreadyInProject: 0,
  skippedSamples: [],
  errorCode: null,
  error: null,
  createdAt: new Date(Date.now() - 3_600_000).toISOString(),
  completedAt: null,
  ...overrides,
})

const MAIL_IMPORTS: MailImportView[] = mail === 'running' ? [mailImport({})] : []

const FILES: DocumentWireRow[] = [
  row('d1', 'Lebenslauf_SebastianKufner.pdf', 'Das Dokument zeigt einen tabellarischen Lebenslauf mit Stationen.'),
  row('d2', '20260910_WB_Organigramm_Kaiserstrasse_v0.13.pptx', 'Die Folie zeigt eine organisatorische Struktur.', {
    fileSize: 1_600_000,
    contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    createdAt: new Date(Date.now() - 16 * 86_400_000).toISOString(),
    ...(unread ? { status: 'failed', errorMessage: 'Nicht lesbar' } : {}),
  }),
]

function useFixtureFetch(): void {
  React.useLayoutEffect(() => {
    const real = window.fetch
    const json = (body: unknown, status = 200): Response =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
        window.location.origin
      )
      const path = url.pathname
      const demo =
        url.searchParams.get('projectId') === DEMO_PROJECT ||
        path.startsWith(`/api/projects/${DEMO_PROJECT}/`) ||
        FILES.some((f) => path.startsWith(`/api/documents/${f.id}/`))
      if (!demo) return real(input, init)
      if (/\/thumbnail$/.test(path)) return new Response(null, { status: 404 })
      if (path === '/api/documents/summary') {
        const failed = FILES.filter((f) => f.status === 'failed')
        return json({
          folders: [
            {
              folderId: null,
              total: FILES.length,
              latest: FILES[0].createdAt,
              readable: FILES.length - failed.length,
              reading: 0,
              failed: failed.length,
              held: 0,
              unindexed: 0,
            },
          ],
          failed: failed.map((f) => ({ id: f.id, folderId: null })),
          failedTruncated: false,
        })
      }
      if (path === '/api/documents') return json({ documents: FILES, nextCursor: null, collectionName: 'demo' })
      if (/\/folders$/.test(path)) return json({ folders: [], rootAccess: 'write' })
      if (path === `/api/projects/${DEMO_PROJECT}/mail-imports`) {
        if (init?.method === 'POST') {
          const { filename, sizeBytes } = JSON.parse(String(init.body)) as { filename: string; sizeBytes: number }
          const started = mailImport({ id: 'imp-new', filename, sizeBytes, status: 'uploading', totalItems: null, processedItems: 0 })
          return json(
            { import: started, partSize: MAIL_PART, partCount: Math.max(1, Math.ceil(sizeBytes / MAIL_PART)), uploadedParts: [] },
            201
          )
        }
        return json({ imports: MAIL_IMPORTS, nextCursor: null, maxSizeBytes: 25e9, partSize: MAIL_PART })
      }
      if (/\/mail-imports\/imp-new\/parts\//.test(path)) return new Promise<Response>(() => undefined)
      return real(input, init)
    }
    return () => {
      window.fetch = real
    }
  }, [])
}

export default function FilesPageDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return <FilesPreview />
}

function FilesPreview(): JSX.Element {
  useFixtureFetch()
  return (
    <div className="bg-background flex h-dvh flex-col">
      <div className="flex h-14 shrink-0 items-center border-b px-4 text-lg font-semibold">Kaiserstraße 43</div>
      <main className="min-h-0 flex-1">
        <ProjectSectionFrame projectId={DEMO_PROJECT} projectName="Kaiserstraße 43">
          <ProjectFileWorkspace
            projectId={DEMO_PROJECT}
            projectName="Kaiserstraße 43"
            collectionName="demo"
            canCollaborate
            currentUserId="u1"
            initialFolders={[]}
            initialFiles={FILES}
            mailImportEnabled={mail !== null}
            initialRootAccess="write"
          />
        </ProjectSectionFrame>
      </main>
      {/* The phone tab bar stand-in: a phone shell has it, a desktop one does not (md: is the shell's own breakpoint). */}
      <nav className="text-muted-foreground flex h-[51px] shrink-0 items-center justify-around border-t text-xs md:hidden">
        <span>Frag {PRODUCT_NAME}</span>
        <span className="text-foreground font-medium">Dateien</span>
        <span>Übersicht</span>
        <span>Postfach</span>
        <span>Mehr</span>
      </nav>
    </div>
  )
}
