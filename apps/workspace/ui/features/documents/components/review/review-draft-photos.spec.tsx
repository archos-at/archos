// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { server } from '@/mocks/server'
import { Toaster } from '@/components/ui/sonner'
import { setPageOwner } from '@/shared/session/page-owner'
import * as session from '@/shared/session/who-is-signed-in'
import type { WhoIsSignedIn } from '@/shared/session/who-is-signed-in'
import { draftsLeftOpen } from '../../lib/drafts-left-open'
import { useChatStore } from '@/features/chat/store'
import { captureSurface, Harness, scriptedRoom, serve, view } from './review.fixtures'

const jpeg = (name = 'site.jpg'): File => new File([new Uint8Array(64)], name, { type: 'image/jpeg' })

let uploads: Array<() => Response>
let deleted: string[]
let posted: Array<Record<string, unknown>>

beforeEach(() => {
  vi.restoreAllMocks()
  window.sessionStorage.clear()
  act(() => void toast.dismiss())
  useChatStore.setState({ currentUserId: 'user_me' })
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
  uploads = []
  deleted = []
  posted = []
  let stored = 0
  serve([])
  server.use(
    http.post('/api/documents/:id/annotations/photos', () => {
      const answer = uploads.shift()
      if (answer) return answer()
      return HttpResponse.json({ photo: { id: `photo-${(stored += 1)}`, addedBy: 'user_me', addedAt: '2026-12-22T09:00:00.000Z' } }, { status: 201 })
    }),
    http.delete('/api/documents/:id/annotations/photos/:photoId', ({ params }) => {
      deleted.push(String(params.photoId))
      return new HttpResponse(null, { status: 204 })
    }),
    http.post('/api/documents/:id/annotations', async ({ request }) => {
      posted.push((await request.json()) as Record<string, unknown>)
      return HttpResponse.json({ annotation: view({ id: 'new' }) }, { status: 201 })
    })
  )
})

const open = () =>
  render(
    <>
      <Harness transport={scriptedRoom().transport} />
      <Toaster />
    </>
  )

async function pointAt(x = 80): Promise<HTMLElement> {
  await userEvent.click(screen.getByRole('button', { name: 'point tool' }))
  const capture = captureSurface()
  fireEvent.pointerDown(capture, { button: 0, clientX: x, clientY: 120, pointerId: 1, pointerType: 'touch' })
  fireEvent.pointerUp(capture, { clientX: x, clientY: 120, pointerId: 1, pointerType: 'touch' })
  return screen.findByTestId('review-draft')
}

const pick = (draft: HTMLElement, ...files: File[]) =>
  fireEvent.change(within(draft).getByTestId('review-draft-photo-input'), { target: { files } })

const photosIn = (draft: HTMLElement) => within(draft).queryAllByTestId('review-draft-body-photos-item')
const ready = (draft: HTMLElement, count: number) =>
  waitFor(() => {
    expect(photosIn(draft)).toHaveLength(count)
    expect(within(draft).queryByText('Uploading…')).toBeNull()
  })

describe('a new point with its photos', () => {
  it('sends several photos together with the words, from the camera and from the library', async () => {
    open()
    await screen.findByTestId('review-empty')
    const draft = await pointAt()
    expect(within(draft).getByTestId('review-draft-camera-input')).toHaveAttribute('capture', 'environment')
    fireEvent.change(within(draft).getByTestId('review-draft-camera-input'), { target: { files: [jpeg('camera.jpg')] } })
    pick(draft, jpeg('a.jpg'), jpeg('b.jpg'))
    await ready(draft, 3)
    fireEvent.click(within(draft).getAllByTestId('review-draft-body-photos-remove')[1])
    await ready(draft, 2)

    await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Geländer fehlt')
    await userEvent.click(within(draft).getByTestId('review-draft-add'))

    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ body: 'Geländer fehlt', shape: 'point' })
    expect(posted[0].photoIds).toHaveLength(2)
    expect(posted[0].photoIds).not.toContain(deleted[0])
    await waitFor(() => expect(screen.queryByTestId('review-draft')).toBeNull())
    expect(deleted).toHaveLength(1)
    expect(screen.queryByText('Draft discarded')).toBeNull()
  })

  it('asks for a few words when there are only photos, since a point needs text', async () => {
    open()
    await screen.findByTestId('review-empty')
    const draft = await pointAt()
    expect(within(draft).queryByTestId('review-draft-needs-text')).toBeNull()
    pick(draft, jpeg())
    await ready(draft, 1)

    expect(within(draft).getByTestId('review-draft-needs-text')).toBeInTheDocument()
    expect(within(draft).getByTestId('review-draft-add')).toBeDisabled()
    await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Riss')
    expect(within(draft).queryByTestId('review-draft-needs-text')).toBeNull()
    expect(within(draft).getByTestId('review-draft-add')).toBeEnabled()
  })

  it('keeps words and photo when the upload fails, sends nothing without it, and uploads it again on request', async () => {
    uploads = [() => HttpResponse.error()]
    open()
    await screen.findByTestId('review-empty')
    const draft = await pointAt()
    await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Geländer fehlt')
    pick(draft, jpeg())
    const retry = await within(draft).findByTestId('review-draft-body-photos-retry')

    expect(within(draft).getByText(/could not be uploaded/)).toBeInTheDocument()
    expect(within(draft).getByTestId('review-draft-add')).toBeDisabled()
    await userEvent.type(within(draft).getByTestId('review-draft-body'), '{Enter}')
    expect(posted).toEqual([])
    expect(within(draft).getByTestId('review-draft-body')).toHaveValue('Geländer fehlt')

    await userEvent.click(retry)
    await waitFor(() => expect(within(draft).queryByTestId('review-draft-body-photos-retry')).toBeNull())
    await ready(draft, 1)
    await userEvent.click(within(draft).getByTestId('review-draft-add'))
    await waitFor(() => expect(posted[0]?.photoIds).toEqual(['photo-1']))
  })

  it('keeps words and photo when setting the point fails', async () => {
    server.use(http.post('/api/documents/:id/annotations', () => HttpResponse.error(), { once: true }))
    open()
    await screen.findByTestId('review-empty')
    const draft = await pointAt()
    await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Geländer fehlt')
    pick(draft, jpeg())
    await ready(draft, 1)
    await userEvent.click(within(draft).getByTestId('review-draft-add'))
    expect(await within(draft).findByRole('alert')).toBeInTheDocument()
    expect(within(draft).getByTestId('review-draft-body')).toHaveValue('Geländer fehlt')

    await userEvent.click(within(draft).getByTestId('review-draft-add'))
    await waitFor(() => expect(posted[0]?.photoIds).toEqual(['photo-1']))
  })

  it('says that a written draft was discarded and brings it back with its photos', async () => {
    open()
    await screen.findByTestId('review-empty')
    const draft = await pointAt()
    await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Geländer fehlt')
    pick(draft, jpeg())
    await ready(draft, 1)
    await userEvent.click(within(draft).getByTestId('review-draft-discard'))
    await waitFor(() => expect(screen.queryByTestId('review-draft')).toBeNull())
    expect(deleted).toEqual([])

    await userEvent.click(await screen.findByRole('button', { name: 'Bring back' }))

    const back = await screen.findByTestId('review-draft')
    expect(within(back).getByTestId('review-draft-body')).toHaveValue('Geländer fehlt')
    await ready(back, 1)
    await userEvent.click(within(back).getByTestId('review-draft-add'))
    await waitFor(() => expect(posted[0]).toMatchObject({ body: 'Geländer fehlt', photoIds: ['photo-1'] }))
  })

  it('closes an empty draft without a word', async () => {
    open()
    await screen.findByTestId('review-empty')
    const draft = await pointAt()
    await userEvent.click(within(draft).getByTestId('review-draft-discard'))
    await waitFor(() => expect(screen.queryByTestId('review-draft')).toBeNull())
    expect(screen.queryByText('Draft discarded')).toBeNull()
  })

  it('stands there again with words and photos when the document was left and is opened again', async () => {
    const { unmount } = open()
    await screen.findByTestId('review-empty')
    const draft = await pointAt()
    await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Geländer fehlt')
    pick(draft, jpeg())
    await ready(draft, 1)
    unmount()
    expect(deleted).toEqual([])

    open()
    const back = await screen.findByTestId('review-draft')
    expect(within(back).getByTestId('review-draft-body')).toHaveValue('Geländer fehlt')
    await ready(back, 1)
  })

  it('keeps words and photos when the place is moved', async () => {
    open()
    await screen.findByTestId('review-empty')
    const draft = await pointAt()
    await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Geländer fehlt')
    pick(draft, jpeg())
    await ready(draft, 1)

    const moved = await pointAt(400)
    expect(within(moved).getByTestId('review-draft-body')).toHaveValue('Geländer fehlt')
    expect(photosIn(moved)).toHaveLength(1)
    await userEvent.click(within(moved).getByTestId('review-draft-add'))
    await waitFor(() => expect(posted[0]).toMatchObject({ x: 0.5, photoIds: ['photo-1'] }))
  })

  describe('when the document is left while the point is being set', () => {
    async function leaveWhileSending() {
      const answer = Promise.withResolvers<Response>()
      server.use(http.post('/api/documents/:id/annotations', () => answer.promise, { once: true }))
      const { unmount } = open()
      await screen.findByTestId('review-empty')
      const draft = await pointAt()
      await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Geländer fehlt')
      pick(draft, jpeg())
      await ready(draft, 1)
      await userEvent.click(within(draft).getByTestId('review-draft-add'))
      unmount()
      open()
      await screen.findByTestId('review-empty')
      await act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
      expect(screen.queryByTestId('review-draft')).toBeNull()
      return answer
    }

    it('is gone once the point is set, so that nobody sets it twice', async () => {
      const answer = await leaveWhileSending()
      await act(async () => answer.resolve(HttpResponse.json({ annotation: view({ id: 'new' }) }, { status: 201 })))
      await waitFor(() => expect(draftsLeftOpen.size).toBe(0))
      expect(screen.queryByTestId('review-draft')).toBeNull()
      expect(deleted).toEqual([])
    })

    it('stands there again with words and photos when setting it failed', async () => {
      const answer = await leaveWhileSending()
      await act(async () => answer.resolve(HttpResponse.error()))
      const back = await screen.findByTestId('review-draft')
      expect(within(back).getByTestId('review-draft-body')).toHaveValue('Geländer fehlt')
      await ready(back, 1)
      await userEvent.click(within(back).getByTestId('review-draft-add'))
      await waitFor(() => expect(posted[0]?.photoIds).toEqual(['photo-1']))
    })
  })

  describe('when the document is opened again by whoever is signed in then', () => {
    const anna = { userId: 'user_anna', organizationId: 'org_1' }
    afterEach(() => setPageOwner(null))

    async function reopenedBy(now: WhoIsSignedIn) {
      setPageOwner(anna)
      vi.spyOn(session, 'whoIsSignedIn').mockResolvedValue(now)
      const { unmount } = open()
      await screen.findByTestId('review-empty')
      const draft = await pointAt()
      await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Geländer fehlt')
      unmount()
      open()
      await screen.findByTestId('review-empty')
    }

    it('gives the draft back to the person who wrote it', async () => {
      await reopenedBy(anna)
      expect(await screen.findByTestId('review-draft-body')).toHaveValue('Geländer fehlt')
    })

    it('drops it for anybody else', async () => {
      await reopenedBy({ userId: 'user_bert', organizationId: 'org_1' })
      await waitFor(() => expect(draftsLeftOpen.size).toBe(0))
      expect(screen.queryByTestId('review-draft')).toBeNull()
    })
  })
})
