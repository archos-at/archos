import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { useAnnotationPhotos, type PhotoTransport } from './use-annotation-photos'

const jpeg = (name = 'site.jpg'): File => new File([new Uint8Array(64)], name, { type: 'image/jpeg' })

let uploaded = 0
const transport = (): PhotoTransport & { upload: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> } => ({
  upload: vi.fn(async () => ({ id: `photo-${(uploaded += 1)}`, addedBy: 'user_anna', addedAt: '2026-12-04T09:00:00.000Z' })),
  remove: vi.fn(async () => null),
})

const mount = (send: PhotoTransport) => renderHook(() => useAnnotationPhotos('doc_1', send))

beforeEach(() => {
  uploaded = 0
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
})

describe('the photos of a message being written', () => {
  it('uploads a picked photo at once and holds its id for the message', async () => {
    const send = transport()
    const { result } = mount(send)

    act(() => result.current.add([jpeg()]))
    expect(result.current.uploading).toBe(true)
    await waitFor(() => expect(result.current.drafts).toMatchObject([{ state: 'ready', previewUrl: 'blob:preview' }]))

    let taken: string[] = []
    act(() => {
      taken = result.current.take()
    })
    expect(taken).toEqual(['photo-1'])
  })

  it('lets the photos go with a written message, and keeps them when the message failed', async () => {
    const { result } = mount(transport())
    act(() => result.current.add([jpeg()]))
    await waitFor(() => expect(result.current.drafts[0]?.state).toBe('ready'))

    act(() => {
      result.current.take()
      result.current.settle(false)
    })
    expect(result.current.drafts).toMatchObject([{ state: 'ready' }])

    act(() => {
      result.current.take()
      result.current.settle(true)
    })
    expect(result.current.drafts).toEqual([])
  })

  it('deletes a photo taken back with its ×', async () => {
    const send = transport()
    const { result } = mount(send)
    act(() => result.current.add([jpeg()]))
    await waitFor(() => expect(result.current.drafts[0]?.state).toBe('ready'))

    act(() => result.current.remove(result.current.drafts[0]?.key ?? ''))

    expect(result.current.drafts).toEqual([])
    expect(send.remove).toHaveBeenCalledWith('photo-1')
  })

  it('takes six photos for one message and says so for the seventh', async () => {
    const send = transport()
    const { result } = mount(send)

    act(() => result.current.add(Array.from({ length: 7 }, (_, index) => jpeg(`site-${index}.jpg`))))

    expect(result.current.drafts).toHaveLength(6)
    expect(result.current.problem).toBe('too-many')
    expect(result.current.canAdd).toBe(false)
    await waitFor(() => expect(send.upload).toHaveBeenCalledTimes(6))
  })

  it('says why the server refused a photo, and drops it', async () => {
    const send = transport()
    send.upload.mockRejectedValueOnce(new AnnotationRequestError(422, 'UNPROCESSABLE', 'HEIC', 'heic'))
    const { result } = mount(send)

    act(() => result.current.add([jpeg()]))

    await waitFor(() => expect(result.current.problem).toBe('heic'))
    expect(result.current.drafts).toEqual([])
  })

  it('refuses a file that is no photo before uploading anything', () => {
    const send = transport()
    const { result } = mount(send)

    act(() => result.current.add([new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' })]))

    expect(result.current.problem).toBe('not-an-image')
    expect(send.upload).not.toHaveBeenCalled()
  })

  it('deletes unsent photos when the composer goes, but not one on its way with a message', async () => {
    const send = transport()
    const { result, unmount } = mount(send)
    act(() => result.current.add([jpeg('a.jpg')]))
    await waitFor(() => expect(result.current.drafts[0]?.state).toBe('ready'))
    act(() => {
      result.current.take()
    })
    act(() => result.current.add([jpeg('b.jpg')]))
    await waitFor(() => expect(result.current.drafts[1]?.state).toBe('ready'))

    unmount()

    expect(send.remove.mock.calls).toEqual([['photo-2']])
  })

  it('keeps a photo that did not go up and sends it again on request', async () => {
    const send = transport()
    send.upload.mockRejectedValueOnce(new TypeError('offline'))
    const { result } = mount(send)
    act(() => result.current.add([jpeg()]))
    await waitFor(() => expect(result.current.drafts).toMatchObject([{ state: 'failed', previewUrl: 'blob:preview' }]))
    expect(result.current).toMatchObject({ failed: true, problem: 'failed' })

    act(() => result.current.retry(result.current.drafts[0]?.key ?? ''))

    await waitFor(() => expect(result.current.drafts).toMatchObject([{ state: 'ready' }]))
    expect(result.current).toMatchObject({ failed: false, problem: null })
  })

  it('offers to upload again what the server had already thrown away', async () => {
    const { result } = mount(transport())
    act(() => result.current.add([jpeg()]))
    await waitFor(() => expect(result.current.drafts[0]?.state).toBe('ready'))
    act(() => {
      result.current.take()
      result.current.settle(false, new AnnotationRequestError(422, 'UNPROCESSABLE', 'gone', 'not-your-draft'))
    })
    expect(result.current.drafts).toMatchObject([{ state: 'failed' }])

    act(() => result.current.retry(result.current.drafts[0]?.key ?? ''))
    await waitFor(() => expect(result.current.drafts[0]?.state).toBe('ready'))
    expect(result.current.take()).toEqual(['photo-2'])
  })

  it('sends up the photos still under way when they come back after being put away', async () => {
    const send = transport()
    let arrive: (photo: unknown) => void = () => undefined
    send.upload.mockImplementationOnce(() => new Promise((resolve) => (arrive = resolve)))
    const { result } = mount(send)
    act(() => result.current.add([jpeg()]))
    await waitFor(() => expect(send.upload).toHaveBeenCalledTimes(1))
    let away: ReturnType<typeof result.current.putAway> = []
    act(() => {
      away = result.current.putAway()
    })
    expect(result.current.drafts).toEqual([])
    act(() => result.current.takeBack(away))
    await waitFor(() => expect(result.current.drafts).toMatchObject([{ state: 'ready' }]))
    await act(async () => arrive({ id: 'late', addedBy: 'user_anna', addedAt: '2026-12-04T09:00:00.000Z' }))
    expect(send.remove).toHaveBeenCalledWith('late')
    expect(result.current.drafts).toHaveLength(1)
  })
})
