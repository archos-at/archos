import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FilePreviewPane } from './file-preview-pane'
import { mockFile } from './file-preview-pane.fixtures'

vi.mock('@/lib/annotations/client', async (actual) => ({
  ...(await actual<typeof import('@/lib/annotations/client')>()),
  readSitePhotoCheck: () => new Promise(() => {}),
}))

describe('the site photo check in the preview rail', () => {
  it('is offered on a photo filed in a project', () => {
    render(
      <FilePreviewPane
        file={{ ...mockFile, filename: 'Baustelle 2026-06-14 09-12-03.jpg', contentType: 'image/jpeg' }}
        projectId="proj-1"
        canManage
      />
    )
    expect(screen.getByTestId('site-photo-check')).toBeInTheDocument()
  })

  it('is never offered on a report, even one whose type says image', () => {
    render(
      <FilePreviewPane
        file={{ ...mockFile, filename: 'Brandschutzkonzept_Wohnbau-Nord.pdf', contentType: 'image/png' }}
        projectId="proj-1"
        canManage
      />
    )
    expect(screen.queryByTestId('site-photo-check')).toBeNull()
  })

  it('is never offered on a PDF', () => {
    render(<FilePreviewPane file={mockFile} projectId="proj-1" canManage />)
    expect(screen.queryByTestId('site-photo-check')).toBeNull()
  })
})
