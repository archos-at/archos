import { fireEvent, screen } from '@testing-library/react'

export const mockFile = {
  id: 'doc-1',
  filename: 'plan.pdf',
  displayName: null,
  fileSize: 1048576,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
}

export function openDetails(): void {
  fireEvent.click(screen.getByTestId('document-view-details-toggle'))
}
