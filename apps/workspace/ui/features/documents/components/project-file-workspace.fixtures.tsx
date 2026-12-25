import { type ReactElement } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { FilePreviewHost } from './file-preview-host'
import { useFilePreviewStore } from '../stores/file-preview-store'
import type { DocumentWireRow } from '../lib/file-item'

export const existing: DocumentWireRow = {
  id: 'doc-eg',
  filename: 'EG.pdf',
  displayName: null,
  fileSize: 10,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-06-14T09:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  assignees: [],
  authoredBy: 'user' as const,
}

/** The workspace under the project's own head, which holds its tool row and the line that says where the reader stands. */
export function inProjectFrame(workspace: ReactElement): ReactElement {
  return (
    <ProjectSectionFrame projectId="proj-1" projectName="Test" pathname="/app/projects/proj-1/files">
      {workspace}
    </ProjectSectionFrame>
  )
}

export function renderWorkspace(ui: ReactElement) {
  return render(
    <>
      {inProjectFrame(ui)}
      <FilePreviewHost />
    </>,
  )
}

const HANG_GUARD_MS = 15_000

export function findFileButton(name: RegExp) {
  return screen.findByRole(
    'button',
    { name: (accessibleName) => name.test(accessibleName) && !/file actions/i.test(accessibleName) },
    { timeout: HANG_GUARD_MS },
  )
}

export async function openFileFilter() {
  await userEvent.click(screen.getByTestId('files-more'))
  await userEvent.click(await screen.findByTestId('files-filter-open'))
}

export function resetPreviewStore() {
  useFilePreviewStore.setState({
    file: null,
    mode: 'modal',
    hidden: false,
    peekWidth: 320,
    context: {},
  })
}

export function makeDataTransfer(files: File[]) {
  return {
    items: files.map((f) => ({ kind: 'file', type: f.type })),
    files,
    types: ['Files'],
  }
}
