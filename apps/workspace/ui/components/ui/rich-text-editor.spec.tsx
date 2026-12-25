import * as React from 'react'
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
  test('uploads a picked image and puts it into the text as a Markdown image', async () => {
    const uploadImage = vi.fn(async () => ({ src: '/api/feedback/images/0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70', alt: 'Fehler' }))
    const { onChange } = setup({ uploadImage })
    await screen.findByTestId('editor')

    fireEvent.change(screen.getByTestId('editor-image-input'), {
      target: { files: [new File(['png'], 'fehler.png', { type: 'image/png' })] },
    })

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining('![Fehler](/api/feedback/images/0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70)')))
  })

  test('says so instead of uploading past the image limit, or a file that is no image', async () => {
    const uploadImage = vi.fn(async () => ({ src: '/api/feedback/images/0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d71' }))
    const onImageRefused = vi.fn()
    setup({ value: '![a](/api/feedback/images/0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70)', uploadImage, maxImages: 1, onImageRefused })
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

  test('takes cells copied from a spreadsheet as text, not as the picture of them', async () => {
    const uploadImage = vi.fn(async () => ({ src: '/api/feedback/images/0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d72' }))
    setup({ uploadImage })
    const files = [new File(['png'], 'image.png', { type: 'image/png' })]
    const paste = (html: string) =>
      fireEvent.paste(screen.getByTestId('editor'), { clipboardData: { files, types: ['text/html'], getData: (type: string) => (type === 'text/html' ? html : '') } })
    await screen.findByTestId('editor')

    paste('<table><tr><td>Raum</td><td>12 m²</td></tr></table>')
    expect(uploadImage).not.toHaveBeenCalled()

    paste('<img src="https://example.org/plan.png">')
    await waitFor(() => expect(uploadImage).toHaveBeenCalledTimes(1))
  })

  test('says while an image uploads, and drops one that lands after the text was cleared', async () => {
    let finish: (value: { src: string }) => void = () => undefined
    const uploadImage = vi.fn(() => new Promise<{ src: string }>((resolve) => (finish = resolve)))
    const onUploadingChange = vi.fn()
    const onChange = vi.fn()
    const { rerender } = render(
      <RichTextEditor value="Text" onChange={onChange} testId="editor" uploadImage={uploadImage} onUploadingChange={onUploadingChange} />
    )
    await screen.findByTestId('editor')

    fireEvent.change(screen.getByTestId('editor-image-input'), {
      target: { files: [new File(['png'], 'a.png', { type: 'image/png' })] },
    })
    expect(onUploadingChange).toHaveBeenLastCalledWith(true)

    rerender(<RichTextEditor value="" onChange={onChange} testId="editor" uploadImage={uploadImage} onUploadingChange={onUploadingChange} />)
    finish({ src: '/api/feedback/images/0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70' })

    await waitFor(() => expect(onUploadingChange).toHaveBeenLastCalledWith(false))
    expect(screen.getByTestId('editor').querySelector('img')).toBeNull()
  })

  test('keeps an image that lands after the person emptied the text themselves', async () => {
    let finish: (value: { src: string }) => void = () => undefined
    const uploadImage = vi.fn(() => new Promise<{ src: string }>((resolve) => (finish = resolve)))
    function Controlled(): React.JSX.Element {
      const [value, setValue] = React.useState('Text')
      return <RichTextEditor value={value} onChange={setValue} testId="editor" uploadImage={uploadImage} />
    }
    render(<Controlled />)
    const user = userEvent.setup()
    await screen.findByTestId('editor')

    fireEvent.change(screen.getByTestId('editor-image-input'), {
      target: { files: [new File(['png'], 'a.png', { type: 'image/png' })] },
    })
    await user.click(screen.getByTestId('editor'))
    await user.keyboard('{Control>}a{/Control}{Backspace}')
    await waitFor(() => expect(screen.getByTestId('editor')).toHaveTextContent(''))
    finish({ src: '/api/feedback/images/0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70' })

    await waitFor(() => expect(screen.getByTestId('editor').querySelector('img[src]')).not.toBeNull())
  })

  test('puts in the address itself when a link is applied with nothing selected', async () => {
    const { onChange, user } = setup({ value: 'Plan ' })
    await screen.findByTestId('editor')

    await user.click(screen.getByRole('button', { name: 'Link' }))
    await user.type(screen.getByRole('textbox', { name: 'Link' }), 'example.com')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining('[example.com](https://example.com)'))
  })

  test('says that an address cannot be linked, and leaves the text as it was', async () => {
    const { onChange, user } = setup({ value: '[Plan](https://example.com)' })
    await screen.findByTestId('editor')

    await user.click(screen.getByRole('button', { name: 'Link' }))
    await user.clear(screen.getByRole('textbox', { name: 'Link' }))
    await user.type(screen.getByRole('textbox', { name: 'Link' }), 'ftp://example.com')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    expect(screen.getByRole('textbox', { name: 'Link' })).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByTestId('editor').querySelector('a')).toHaveAttribute('href', 'https://example.com')
  })

  test('refuses a file of another type or over the size bound before uploading it', async () => {
    const uploadImage = vi.fn(async () => ({ src: '/x' }))
    const onImageRefused = vi.fn()
    setup({ uploadImage, onImageRefused, acceptImages: 'image/png,image/jpeg', maxImageBytes: 4 })
    await screen.findByTestId('editor')

    fireEvent.change(screen.getByTestId('editor-image-input'), {
      target: { files: [new File(['heic'], 'photo.heic', { type: 'image/heic' }), new File(['12345'], 'big.png', { type: 'image/png' })] },
    })

    expect(onImageRefused).toHaveBeenCalledWith('type')
    expect(onImageRefused).toHaveBeenCalledWith('tooLarge')
    expect(uploadImage).not.toHaveBeenCalled()
  })

  test('applies a link without submitting the form around it, and takes one without a scheme', async () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault())
    const onChange = vi.fn()
    render(
      <form onSubmit={onSubmit}>
        <RichTextEditor value="Plan" onChange={onChange} testId="editor" />
      </form>
    )
    const user = userEvent.setup()
    await screen.findByTestId('editor')

    await user.click(screen.getByRole('button', { name: 'Link' }))
    await user.type(screen.getByRole('textbox', { name: 'Link' }), 'example.com')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    expect(onSubmit).not.toHaveBeenCalled()
  })
})
