import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DocumentView } from './document-view/document-view'
import { openDetails } from './document-view/document-view.fixtures'
import type { DocumentVersionListResponse } from '@/lib/documents/lifecycle-types'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const file = {
  id: 'doc-1',
  filename: 'Brandschutzkonzept.pdf',
  displayName: null,
  fileSize: 1_048_576,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: ['Grundriss'],
  topics: null,
  capture: null,
}

const listing: DocumentVersionListResponse = {
  documentId: 'doc-1',
  lifecycle: 'active',
  publishedVersionId: null,
  versions: [
    {
      id: 'ver_1',
      documentId: 'doc-1',
      versionNumber: 1,
      state: 'in_review',
      contentType: 'text/markdown',
      fileSize: 18_400,
      contentHash: 'sha256:1',
      submittedBy: 'u-2',
      submittedAt: '2026-09-03T10:15:00.000Z',
      reviewedBy: null,
      reviewedAt: null,
      approvedBy: null,
      approvedAt: null,
      publishedBy: null,
      publishedAt: null,
      reviewComment: null,
      createdBy: 'u-2',
      createdAt: '2026-09-02T07:30:00.000Z',
      updatedAt: '2026-09-03T10:15:00.000Z',
    },
  ],
}

const renderPane = () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/versions/reviewers')) return Response.json({ candidates: [] })
      if (url.endsWith('/versions')) return Response.json(listing)
      return Response.json({})
    })
  )
  return render(
    <DocumentView placement="page"
      file={file}
      projectId="proj-1"
      projectName="Wohnbau Nord"
      canCollaborate
      lifecyclePermissions={['project:view', 'project:edit', 'project:documents:write']}
      viewerUserId="u-1"
    />
  )
}

describe('the revisions sit in Details, which open on the reader’s word', () => {
  it('mounts them once Details open, when the surface passes lifecycle permissions', async () => {
    renderPane()
    expect(screen.queryByTestId('document-revisions')).toBeNull()

    openDetails()

    expect(await screen.findByTestId('document-revisions')).toBeInTheDocument()
  })
})
