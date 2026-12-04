import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../hooks/use-mentionable-people', () => ({
  useMentionablePeople: () => ({ people: [], loading: false, error: null }),
}))

import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { useAnnotationPhotos, type PhotoTransport } from '../../../hooks/use-annotation-photos'
import { Composer, type ComposerSend } from '../composer'
import { MessagePhotos } from './message-photos'

const jpeg = (name = 'site.jpg'): File => new File([new Uint8Array(64)], name, { type: 'image/jpeg' })

let uploaded = 0
const transport = () => ({
  upload: vi.fn(async () => ({ id: `photo-${(uploaded += 1)}`, addedBy: 'user_anna', addedAt: '2026-12-04T09:00:00.000Z' })),
  remove: vi.fn(async () => null),
})

function Reply({ send, onSubmit }: { send: PhotoTransport; onSubmit: (body: string, options: ComposerSend) => Promise<void> }) {
  const photos = useAnnotationPhotos('doc_1', send)
  return <Composer testId="reply" placeholder="Reply" submitLabel="Send" onSubmit={onSubmit} photos={photos} />
}

beforeEach(() => {
  uploaded = 0
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
})

describe('a photo in the reply composer', () => {
  it('has its own button, a 44px square on a touch screen, labelled for the click map', () => {
    render(<Reply send={transport()} onSubmit={vi.fn()} />)

    const button = screen.getByTestId('reply-photo-add')
    expect(button).toHaveAttribute('data-attr', 'review-photo-add')
    expect(button).toHaveClass('pointer-coarse:size-11')
    expect(button).toHaveAccessibleName('Add photo')
  })

  it('shows a picked photo under the field and sends its id with the reply', async () => {
    const onSubmit = vi.fn(async () => undefined)
    render(<Reply send={transport()} onSubmit={onSubmit} />)

    fireEvent.change(screen.getByTestId('reply-photo-input'), { target: { files: [jpeg()] } })
    await waitFor(() => expect(screen.getByTestId('reply-photos').querySelectorAll('img')).toHaveLength(1))
    await userEvent.type(screen.getByTestId('reply'), 'Like this on site')
    await waitFor(() => expect(screen.getByTestId('reply-send')).toBeEnabled())
    await userEvent.click(screen.getByTestId('reply-send'))

    expect(onSubmit).toHaveBeenCalledWith('Like this on site', expect.objectContaining({ mentions: [], photoIds: ['photo-1'] }))
    await waitFor(() => expect(screen.queryByTestId('reply-photos')).not.toBeInTheDocument())
  })

  it('takes a pasted screenshot', async () => {
    const send = transport()
    render(<Reply send={send} onSubmit={vi.fn()} />)

    fireEvent.paste(screen.getByTestId('reply'), { clipboardData: { files: [new File([new Uint8Array(8)], 'image.png', { type: 'image/png' })] } })

    await waitFor(() => expect(send.upload).toHaveBeenCalledTimes(1))
    expect(screen.getAllByTestId('reply-photos-item')).toHaveLength(1)
  })

  it('takes a photo back with its ×, from the server too', async () => {
    const send = transport()
    render(<Reply send={send} onSubmit={vi.fn()} />)
    fireEvent.change(screen.getByTestId('reply-photo-input'), { target: { files: [jpeg()] } })
    await waitFor(() => expect(send.upload).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText('Uploading…')).not.toBeInTheDocument())

    await userEvent.click(screen.getByTestId('reply-photos-remove'))

    expect(screen.queryByTestId('reply-photos-item')).not.toBeInTheDocument()
    expect(send.remove).toHaveBeenCalledWith('photo-1')
  })

  it('says plainly why a photo was refused', async () => {
    const send = transport()
    send.upload.mockRejectedValueOnce(new AnnotationRequestError(422, 'UNPROCESSABLE', 'HEIC', 'heic'))
    render(<Reply send={send} onSubmit={vi.fn()} />)

    fireEvent.change(screen.getByTestId('reply-photo-input'), { target: { files: [jpeg()] } })

    expect(await screen.findByTestId('reply-photos-problem')).toHaveTextContent('This browser cannot convert HEIC photos.')
  })
})

describe('the photos of a sent message', () => {
  const photos = [
    { id: 'p1', addedBy: 'user_anna', addedAt: '2026-12-04T09:00:00.000Z' },
    { id: 'p2', addedBy: 'user_anna', addedAt: '2026-12-04T09:00:00.000Z' },
  ]

  it('shows each as a small copy and opens it large, stepping on with the arrow keys; Esc closes', async () => {
    render(<MessagePhotos documentId="doc_1" photos={photos} />)

    const thumbnails = screen.getAllByTestId('review-photos-open')
    expect(thumbnails[0]?.querySelector('img')).toHaveAttribute('src', '/api/documents/doc_1/annotations/photos/p1?size=thumbnail')
    expect(thumbnails[0]).toHaveAttribute('data-attr', 'review-photo-open')

    await userEvent.click(thumbnails[1] as HTMLElement)
    expect(await screen.findByTestId('review-photo-viewer-image')).toHaveAttribute('src', '/api/documents/doc_1/annotations/photos/p2')
    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getByTestId('review-photo-viewer-image')).toHaveAttribute('src', '/api/documents/doc_1/annotations/photos/p1')

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('review-photo-viewer')).not.toBeInTheDocument())
  })

  it('takes a guest page’s own photo route', () => {
    render(<MessagePhotos documentId="doc_1" photos={photos} sourceOf={(photo, size) => `/guest/photos/${photo.id}/${size}`} />)

    expect(screen.getAllByTestId('review-photos-open')[0]?.querySelector('img')).toHaveAttribute('src', '/guest/photos/p1/thumbnail')
  })

  it('shows nothing for a message without photos', () => {
    const { container } = render(<MessagePhotos documentId="doc_1" photos={undefined} />)
    expect(container).toBeEmptyDOMElement()
  })
})
