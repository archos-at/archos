import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { shelfGet } from '@/test-utils/shelf-handlers'
import type { FileItem } from '../file-types'
import { FilePreviewHost } from './file-preview-host'
import type { FolderNavMenuProps } from './folder-nav-menu'
import { OfficeShelfWorkspace } from './office-shelf-workspace'
import { resetPreviewStore } from './project-file-workspace.fixtures'

const drawnFolders: string[] = []
vi.mock('./folder-nav-menu', async (importOriginal) => {
  const { FolderNavMenu } = await importOriginal<typeof import('./folder-nav-menu')>()
  return {
    FolderNavMenu: (props: FolderNavMenuProps): ReactNode => {
      drawnFolders.push(props.folder.name)
      return <FolderNavMenu {...props} />
    },
  }
})

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/office-shelf',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: { acceptedTypes: '.pdf', acceptedMimeTypes: ['application/pdf'], maxTotalSizeMB: 1, maxFileSize: 1, maxTotalSize: 1, maxFileCount: 1 },
  }),
}))

const DOCUMENTS = [1, 2, 3, 4].map((nth) => ({
  id: `doc-${nth}`,
  filename: `Plan_${nth}.pdf`,
  fileSize: nth * 1000,
  contentType: 'application/pdf',
  status: 'completed',
  createdAt: `2026-01-0${nth}T00:00:00Z`,
  errorMessage: null,
}))
const FOLDERS = ['Details', 'Referenzen'].map((name) => ({ id: name, name, path: name, parentId: null, createdAt: '2026-01-01T00:00:00Z' }))

const drawnFiles: string[] = []
const fileActions = (file: FileItem): [] => {
  drawnFiles.push(file.filename)
  return []
}
const rowOf = (name: string): HTMLElement => {
  const row = screen.getAllByTestId('file-list-row').find((element) => element.textContent?.includes(name))
  if (!row) throw new Error(`no row ${name}`)
  return row
}

describe('a level of files and folders', () => {
  beforeEach(async () => {
    window.localStorage.setItem('files.view', 'list')
    server.use(
      http.get('/api/office-shelf/folders', () => HttpResponse.json({ folders: FOLDERS })),
      shelfGet('office_shelf', '/api/documents', () => HttpResponse.json({ documents: DOCUMENTS, nextCursor: null, canManage: true })),
      http.get('/api/documents/:id/preview', () => HttpResponse.json({ url: null }))
    )
    render(
      <>
        <OfficeShelfWorkspace canManage fileActions={fileActions} />
        <FilePreviewHost />
      </>
    )
    await screen.findByText('Plan_1.pdf')
    await screen.findByText('Details')
  })
  afterEach(() => {
    window.localStorage.clear()
    resetPreviewStore()
  })

  const forgetWhatWasDrawn = (): void => {
    drawnFiles.length = 0
    drawnFolders.length = 0
  }

  it('draws only the file that is ticked', async () => {
    await userEvent.click(screen.getByTestId('selection-start'))
    await waitFor(() => expect(screen.getAllByTestId('file-list-check')).toHaveLength(DOCUMENTS.length))
    forgetWhatWasDrawn()
    await userEvent.click(rowOf('Plan_2.pdf'))
    expect(rowOf('Plan_2.pdf')).toHaveAttribute('aria-selected', 'true')
    expect(new Set(drawnFiles)).toEqual(new Set(['Plan_2.pdf']))
    expect(drawnFolders).toEqual([])
  })

  it('draws no file and no menu again to show the checkboxes', async () => {
    forgetWhatWasDrawn()
    await userEvent.click(screen.getByTestId('selection-start'))
    await waitFor(() => expect(screen.getAllByTestId('file-list-check')).toHaveLength(DOCUMENTS.length))
    expect(screen.getAllByTestId('folder-list-check')).toHaveLength(FOLDERS.length)
    expect(drawnFiles).toEqual([])
    expect(drawnFolders).toEqual([])
  })

  it('draws only the file that is opened', async () => {
    forgetWhatWasDrawn()
    await userEvent.click(rowOf('Plan_3.pdf'))
    await waitFor(() => expect(rowOf('Plan_3.pdf')).toHaveAttribute('aria-selected', 'true'))
    expect(new Set(drawnFiles)).toEqual(new Set(['Plan_3.pdf']))
    expect(drawnFolders).toEqual([])
  })
})
