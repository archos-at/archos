import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1e6,
      maxTotalSize: 100 * 1e6,
      maxFileCount: 10,
    },
  }),
}))

import { ProjectUppyUpload } from './project-uppy-upload'

describe('ProjectUppyUpload', () => {
  it('does not offer a folder to a finger, because iOS Safari cannot pick one', async () => {
    const user = userEvent.setup()
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
    try {
      render(<ProjectUppyUpload onUpload={vi.fn()} isUploading={false} allowFolders />)
      await user.click(screen.getByTestId('project-upload-trigger'))
      expect(await screen.findByTestId('project-upload-files-item')).toBeInTheDocument()
      expect(screen.queryByTestId('project-upload-folder-item')).toBeNull()
    } finally {
      window.matchMedia = real
    }
  })
})

describe('ProjectUppyUpload — picking into a named folder', () => {
  it('hands the folder of „Hierher hochladen“ to the upload, and none for a plain pick after it', async () => {
    const onUpload = vi.fn()
    const pickFilesRef: { current: ((folderId?: string | null) => void) | null } = { current: null }
    const user = userEvent.setup()
    render(<ProjectUppyUpload onUpload={onUpload} isUploading={false} pickFilesRef={pickFilesRef} />)
    const input = screen.getByTestId('project-upload-input') as HTMLInputElement

    pickFilesRef.current?.('f9')
    await user.upload(input, new File(['%PDF'], 'Plan.pdf', { type: 'application/pdf' }))
    await vi.waitFor(() => expect(onUpload).toHaveBeenCalledTimes(1))
    expect(onUpload.mock.calls[0]?.[1]).toEqual({ folderId: 'f9' })

    pickFilesRef.current?.()
    await user.upload(input, new File(['%PDF'], 'Plan 2.pdf', { type: 'application/pdf' }))
    await vi.waitFor(() => expect(onUpload).toHaveBeenCalledTimes(2))
    expect(onUpload.mock.calls[1]?.[1]).toBeUndefined()
  })
})
