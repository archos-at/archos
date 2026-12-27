import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../hooks/use-mentionable-people', () => ({
  useMentionablePeople: () => ({ people: [], loading: false, error: null }),
}))

import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { useAnnotationPhotos, type PhotoTransport } from '../../../hooks/use-annotation-photos'
import { Composer, type ComposerSend } from '../composer'
import { GuestAccessProvider } from '../guests/guest-access'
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

  it('leaves cells copied from a spreadsheet to the field and takes no picture of them', () => {
    const send = transport()
    render(<Reply send={send} onSubmit={vi.fn()} />)
    const paste = (html: string) =>
      fireEvent.paste(screen.getByTestId('reply'), { clipboardData: { files: [jpeg()], getData: (type: string) => (type === 'text/html' ? html : '') } })

    expect(paste('<table><tr><td>Raum</td><td>12 m²</td></tr></table>')).toBe(true)
    expect(screen.queryByTestId('reply-photos')).not.toBeInTheDocument()
    expect(paste('')).toBe(false)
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

const guestSession = {
  guest: { id: 'guest_lena', name: 'Lena Gruber', label: null },
  document: { id: 'doc_1', name: 'Ground floor', picture: false },
  reviewOpen: true,
  expiresAt: '2026-12-05T09:00:00.000Z',
}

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

  it('asks a guest’s own photo route on the page their link opened', async () => {
    render(
      <GuestAccessProvider session={guestSession}>
        <MessagePhotos documentId="doc_1" photos={photos} />
      </GuestAccessProvider>
    )

    const thumbnails = screen.getAllByTestId('review-photos-open')
    expect(thumbnails[0]?.querySelector('img')).toHaveAttribute('src', '/api/guest/review/photos/p1?size=thumbnail')
    await userEvent.click(thumbnails[0] as HTMLElement)
    expect(await screen.findByTestId('review-photo-viewer-image')).toHaveAttribute('src', '/api/guest/review/photos/p1')
  })
})
