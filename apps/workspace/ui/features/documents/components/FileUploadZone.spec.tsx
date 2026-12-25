import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { FileUploadZone } from './FileUploadZone'

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({ fileUpload: { acceptedTypes: '.pdf', acceptedMimeTypes: ['application/pdf'] } }),
}))

const PDF = new File(['content'], 'plan.pdf', { type: 'application/pdf' })

test('hands the picked files on', async () => {
  const onUpload = vi.fn()
  render(<FileUploadZone acceptedTypes=".pdf" onUpload={onUpload} />)

  fireEvent.change(screen.getByTestId('nv-upload-input-element'), { target: { files: [PDF] } })

  await waitFor(() => expect(onUpload).toHaveBeenCalledWith([PDF]))
})

test('takes nothing while an upload runs', () => {
  const onUpload = vi.fn()
  render(<FileUploadZone acceptedTypes=".pdf" onUpload={onUpload} isUploading />)

  expect(screen.getByRole('button')).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByTestId('nv-upload-input-element')).toBeDisabled()
})
