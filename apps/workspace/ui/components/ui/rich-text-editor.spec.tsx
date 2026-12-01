import { fireEvent, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { RichTextEditor } from './rich-text-editor'

function setup(props: Partial<React.ComponentProps<typeof RichTextEditor>> = {}) {
  const onChange = vi.fn()
  render(<RichTextEditor value="Der **Upload** bleibt stehen." onChange={onChange} testId="editor" ariaLabel="Nachricht" {...props} />)
  return { onChange, user: userEvent.setup() }
}

describe('RichTextEditor', () => {
  test('shows Markdown formatted, and names itself for a screen reader', async () => {
    setup()

    const editor = await screen.findByTestId('editor')
    expect(editor).toHaveAttribute('aria-label', 'Nachricht')
    expect(editor.querySelector('strong')).toHaveTextContent('Upload')
  })

  test('formats from the toolbar and hands back Markdown', async () => {
    const { onChange, user } = setup()
    await screen.findByTestId('editor')

    await user.click(screen.getByRole('button', { name: 'Bulleted list' }))

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('- Der **Upload** bleibt stehen.'))
    expect(screen.getByRole('button', { name: 'Bulleted list' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('uploads a picked image and puts it into the text as a Markdown image', async () => {
    const uploadImage = vi.fn(async () => ({ src: '/api/feedback/images/1', alt: 'Fehler' }))
    const { onChange } = setup({ uploadImage })
    await screen.findByTestId('editor')

    fireEvent.change(screen.getByTestId('editor-image-input'), {
      target: { files: [new File(['png'], 'fehler.png', { type: 'image/png' })] },
    })

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining('![Fehler](/api/feedback/images/1)')))
  })

  test('says so instead of uploading past the image limit, or a file that is no image', async () => {
    const uploadImage = vi.fn(async () => ({ src: '/api/feedback/images/2' }))
    const onImageRefused = vi.fn()
    setup({ value: '![a](/api/feedback/images/1)', uploadImage, maxImages: 1, onImageRefused })
    await screen.findByTestId('editor')

    fireEvent.change(screen.getByTestId('editor-image-input'), {
      target: { files: [new File(['png'], 'b.png', { type: 'image/png' })] },
    })
    expect(onImageRefused).toHaveBeenCalledWith('tooMany')

    fireEvent.change(screen.getByTestId('editor-image-input'), {
      target: { files: [new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' })] },
    })
    expect(onImageRefused).toHaveBeenCalledWith('type')
    expect(uploadImage).not.toHaveBeenCalled()
  })

  test('offers no image button without an upload', async () => {
    setup()
    await screen.findByTestId('editor')
    expect(screen.queryByRole('button', { name: 'Insert image' })).not.toBeInTheDocument()
  })
})
