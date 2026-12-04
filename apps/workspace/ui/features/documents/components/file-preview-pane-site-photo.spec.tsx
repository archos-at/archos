import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import type { SitePhotoCheck } from '@/lib/annotations/site-photo-wire'
import { FilePreviewPane } from './file-preview-pane'
import { mockFile } from './file-preview-pane.fixtures'

const read = vi.hoisted(() => vi.fn())

vi.mock('@/lib/annotations/client', async (actual) => ({
  ...(await actual<typeof import('@/lib/annotations/client')>()),
  readSitePhotoCheck: read,
}))

const checked: SitePhotoCheck = {
  photoId: 'photo',
  outcome: 'checked',
  marks: [
    {
      annotationId: 'm1',
      documentId: 'plan',
      documentName: 'Grundriss EG.pdf',
      number: 4,
      kind: 'defect',
      body: 'Brandschutztür fehlt',
      page: 1,
      verdict: 'fixed',
      dismissed: false,
      open: true,
      proposal: 'resolve',
      canEdit: true,
    },
  ],
  asked: 0,
  more: false,
  leftOut: 0,
  checkedAt: '2026-12-02T10:00:00.000Z',
}

const photo = { ...mockFile, filename: 'Baustelle 2026-06-14 09-12-03.jpg', contentType: 'image/jpeg' }

describe('the site photo check in the preview rail', () => {
  it('shows what the check found on a photo filed in a project, with no button to start it', async () => {
    read.mockResolvedValue(checked)
    render(<FilePreviewPane file={photo} projectId="proj-1" canManage />)

    expect(await screen.findByTestId('site-photo-findings')).toHaveTextContent('Shows 1 open mark fixed')
    expect(screen.queryByTestId('site-photo-check-run')).toBeNull()
  })

  it('stays quiet until the photo was checked', async () => {
    read.mockResolvedValue({ ...checked, outcome: 'never', marks: [], checkedAt: null })
    render(<FilePreviewPane file={photo} projectId="proj-1" canManage />)

    await waitFor(() => expect(read).toHaveBeenCalled())
    expect(screen.queryByTestId('site-photo-findings')).toBeNull()
  })

  it('is never asked about a report, even one whose type says image', () => {
    read.mockClear()
    render(
      <FilePreviewPane
        file={{ ...mockFile, filename: 'Brandschutzkonzept_Wohnbau-Nord.pdf', contentType: 'image/png' }}
        projectId="proj-1"
        canManage
      />
    )
    expect(read).not.toHaveBeenCalled()
  })

  it('is never asked about a PDF', () => {
    read.mockClear()
    render(<FilePreviewPane file={mockFile} projectId="proj-1" canManage />)
    expect(read).not.toHaveBeenCalled()
  })
})
