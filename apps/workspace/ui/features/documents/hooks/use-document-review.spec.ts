// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { renderHook, waitFor } from '@/test-utils'
import { server } from '@/mocks/server'
import type { AnnotationView } from '@/lib/annotations/types'
import { useDocumentReview } from './use-document-review'
import { useChatStore } from '@/features/chat/store'
import { view, scriptedRoom, ANNA, listBody } from '../components/review/review.fixtures'

beforeEach(() => useChatStore.setState({ currentUserId: 'user_me' }))

const OUTSIDER_PRESENT = {
  meeting: {
    id: 'meeting_1',
    documentId: 'doc_1',
    startedBy: 'user_me',
    startedAt: '2026-12-11T09:00:00.000Z',
    day: '2026-12-11',
    endedAt: null,
    people: [{ personId: 'guest_lena', name: 'Lena Gruber', label: null, external: true, present: true }],
    sheets: [],
  },
  records: [],
  minutes: [],
  proposal: null,
}

const ABSENT_OUTSIDER = {
  ...OUTSIDER_PRESENT.meeting,
  people: OUTSIDER_PRESENT.meeting.people.map((person) => ({ ...person, present: false })),
}

const ANNAS_RECORD = {
  meetingId: 'meeting_1',
  annotationId: 'office',
  documentId: 'doc_1',
  decision: 'Bleibt so.',
  assigneeId: null,
  assigneeName: null,
  dueOn: null,
  closed: false,
  recordedBy: 'user_anna',
  recordedAt: '2026-12-11T09:30:00.000Z',
  day: '2026-12-11',
}

describe('the review', () => {
  it("never draws a mark of the document left behind: a re-read that answers after the switch lands nowhere", async () => {
    let release: () => void = () => {}
    server.use(
      http.get('/api/documents/:id/annotations', () => HttpResponse.json({ annotations: [], canAnnotate: true })),
      http.get('/api/documents/:id/annotations/:annotationId', async () => {
        await new Promise<void>((resolve) => (release = resolve))
        return HttpResponse.json({ annotation: view({ id: 'theirs', documentId: 'doc_1', body: 'Auf Dokument A' }) })
      })
    )
    const room = scriptedRoom()
    const { result, rerender } = renderHook(({ id }) => useDocumentReview(id, { enabled: true, transport: room.transport }), {
      initialProps: { id: 'doc_1' },
    })
    await waitFor(() => expect(result.current.load).toBe('ready'))
    room.send({
      kind: 'event',
      event: { kind: 'annotations.changed', annotationIds: ['theirs'], change: 'created', actor: { ...ANNA } },
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))

    rerender({ id: 'doc_2' })
    await waitFor(() => expect(result.current.load).toBe('ready'))
    release()
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))

    expect(result.current.annotations).toEqual([])
  })

  it('stays ready when the list of the document left behind fails late', async () => {
    let fail: () => void = () => {}
    server.use(
      http.get('/api/documents/:id/annotations', async ({ params }) => {
        if (params.id !== 'doc_1') return HttpResponse.json({ annotations: [], canAnnotate: true })
        await new Promise<void>((resolve) => (fail = resolve))
        return HttpResponse.json({}, { status: 500 })
      })
    )
    const room = scriptedRoom()
    const { result, rerender } = renderHook(({ id }) => useDocumentReview(id, { enabled: true, transport: room.transport }), {
      initialProps: { id: 'doc_1' },
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

    rerender({ id: 'doc_2' })
    await waitFor(() => expect(result.current.load).toBe('ready'))
    fail()
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))

    expect(result.current.load).toBe('ready')
  })

  it('shows nothing of the document left behind while the next one loads, nor after its list fails', async () => {
    const second = { fail: null as (() => void) | null }
    server.use(
      http.get('/api/documents/:id/annotations', async ({ params }) => {
        if (params.id === 'doc_1') {
          return HttpResponse.json(
            listBody({
              annotations: [view({ id: 'm', documentId: 'doc_1' })],
              canMeasure: true,
              agentWakes: true,
              canInvite: true,
              canMeet: true,
            })
          )
        }
        await new Promise<void>((resolve) => (second.fail = resolve))
        return HttpResponse.json({}, { status: 500 })
      }),
      http.get('/api/documents/:id/review/meeting', () => HttpResponse.json({ meeting: null, records: [], minutes: [], proposal: null }))
    )
    const room = scriptedRoom()
    const { result, rerender } = renderHook(({ id }) => useDocumentReview(id, { enabled: true, transport: room.transport }), {
      initialProps: { id: 'doc_1' },
    })
    await waitFor(() => expect(result.current.annotations).toHaveLength(1))
    expect(result.current.canAnnotate).toBe(true)
    expect(result.current.canMeet).toBe(true)
    expect(result.current.tape.available).toBe(true)

    rerender({ id: 'doc_2' })
    expect(result.current.annotations).toEqual([])
    expect(result.current.tape.available).toBe(false)
    expect(result.current.canAnnotate).toBe(false)
    expect(result.current.agentWakes).toBe(false)
    expect(result.current.canInvite).toBe(false)
    expect(result.current.canMeet).toBe(false)

    await waitFor(() => expect(second.fail).not.toBeNull())
    act(() => second.fail?.())
    await waitFor(() => expect(result.current.load).toBe('error'))
    expect(result.current.annotations).toEqual([])
    expect(result.current.canAnnotate).toBe(false)
  })

  it('lists the marks of a sheet only once its meeting state is known, all at once, so none flashes on a shared screen', async () => {
    let answerMeeting: (() => void) | null = null
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json(
          listBody({
            annotations: [view({ id: 'office', documentId: 'doc_1' }), view({ id: 'shared', documentId: 'doc_1', sharedWith: ['guest_lena'] })],
            canMeet: true,
          })
        )
      ),
      http.get('/api/documents/:id/review/meeting', async () => {
        await new Promise<void>((resolve) => (answerMeeting = resolve))
        return HttpResponse.json({ meeting: null, records: [], minutes: [], proposal: null })
      })
    )
    const room = scriptedRoom()
    const { result } = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport: room.transport }))
    await waitFor(() => expect(result.current.canMeet).toBe(true))
    expect(result.current.load).toBe('loading')
    expect(result.current.annotations).toEqual([])

    await waitFor(() => expect(answerMeeting).not.toBeNull())
    act(() => answerMeeting?.())
    await waitFor(() => expect(result.current.load).toBe('ready'))
    expect(result.current.annotations.map((annotation) => annotation.id).sort()).toEqual(['office', 'shared'])
  })

  it.each([
    { reads: 'a later read fails, then the earlier one finds an outsider present', first: 'outsider', second: 'fails', failing: 1, shown: [] },
    { reads: 'an earlier read fails, then the later one finds an outsider present', first: 'fails', second: 'outsider', failing: 0, shown: [] },
    { reads: 'both reads fail', first: 'fails', second: 'fails', failing: 1, shown: ['office'] },
  ] as const)('settles the marks only once no read of the meeting state is left to answer: $reads', async ({ first, second, failing, shown }) => {
    const answers: Array<() => void> = []
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json(listBody({ annotations: [view({ id: 'office', documentId: 'doc_1' })], canMeet: true }))
      ),
      http.get('/api/documents/:id/annotations/:annotationId', () =>
        HttpResponse.json({ annotation: view({ id: 'office', documentId: 'doc_1' }) })
      ),
      http.get('/api/documents/:id/review/meeting', async () => {
        const outcome = answers.length === 0 ? first : second
        await new Promise<void>((resolve) => answers.push(resolve))
        return outcome === 'fails' ? HttpResponse.json({}, { status: 500 }) : HttpResponse.json(OUTSIDER_PRESENT)
      })
    )
    const room = scriptedRoom()
    const { result } = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport: room.transport }))
    await waitFor(() => expect(result.current.canMeet).toBe(true))
    room.send({
      kind: 'event',
      event: { kind: 'annotations.changed', annotationIds: ['office'], change: 'updated', actor: { ...ANNA } },
    })
    await waitFor(() => expect(answers).toHaveLength(2))

    act(() => answers[failing]?.())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(result.current.load).toBe('loading')
    expect(result.current.annotations).toEqual([])

    act(() => answers[1 - failing]?.())
    await waitFor(() => expect(result.current.load).toBe('ready'))
    expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(shown)
  })

  it('reads the meeting state afresh on coming back from a model, which has no review, so an outsider who joined meanwhile sees no office-only mark', async () => {
    let outsider = false
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json(listBody({ annotations: [view({ id: 'office', documentId: 'doc_1' })], canMeet: true }))
      ),
      http.get('/api/documents/:id/review/meeting', async () => {
        if (!outsider) return HttpResponse.json({ meeting: null, records: [], minutes: [], proposal: null })
        await new Promise(() => {})
        return HttpResponse.json(OUTSIDER_PRESENT)
      })
    )
    const room = scriptedRoom()
    const drawn: string[][] = []
    const { result, rerender } = renderHook(
      ({ id, enabled }) => {
        const review = useDocumentReview(id, { enabled, transport: room.transport })
        drawn.push(review.annotations.map((annotation) => annotation.id))
        return review
      },
      { initialProps: { id: 'doc_1', enabled: true } }
    )
    await waitFor(() => expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(['office']))

    rerender({ id: 'model_1', enabled: false })
    outsider = true
    const back = drawn.length
    rerender({ id: 'doc_1', enabled: true })

    expect(drawn.slice(back).flat()).toEqual([])
  })

  it("settles the next sheet when the meeting of the one before ends only after the switch", async () => {
    let answerEnd: (() => void) | null = null
    const running = { ...OUTSIDER_PRESENT.meeting, people: [] }
    server.use(
      http.get('/api/documents/:id/annotations', ({ params }) =>
        HttpResponse.json(listBody({ annotations: [view({ id: `m_${String(params.id)}`, documentId: String(params.id) })], canMeet: true }))
      ),
      http.get('/api/documents/:id/review/meeting', ({ params }) =>
        HttpResponse.json({ meeting: params.id === 'doc_1' ? running : null, records: [], minutes: [], proposal: null })
      ),
      http.patch('/api/documents/:id/review/meeting', async () => {
        await new Promise<void>((resolve) => (answerEnd = resolve))
        return HttpResponse.json({ meeting: { ...running, endedAt: '2026-12-11T10:00:00.000Z' } })
      })
    )
    const room = scriptedRoom()
    const { result, rerender } = renderHook(({ id }) => useDocumentReview(id, { enabled: true, transport: room.transport }), {
      initialProps: { id: 'doc_1' },
    })
    await waitFor(() => expect(result.current.meeting.meeting).not.toBeNull())
    let ended: Promise<unknown> = Promise.resolve()
    act(() => {
      ended = result.current.meeting.end()
    })
    await waitFor(() => expect(answerEnd).not.toBeNull())

    rerender({ id: 'doc_2' })
    await waitFor(() => expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(['m_doc_2']))
    act(() => answerEnd?.())
    await act(() => ended)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))

    expect(result.current.load).toBe('ready')
    expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(['m_doc_2'])
  })

  it('keeps an outsider marked present though a read sent before the change answers after it', async () => {
    let meeting = ABSENT_OUTSIDER
    const answers: Array<() => void> = []
    let reads = 0
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json(listBody({ annotations: [view({ id: 'office', documentId: 'doc_1' })], canMeet: true }))
      ),
      http.get('/api/documents/:id/annotations/:annotationId', () =>
        HttpResponse.json({ annotation: view({ id: 'office', documentId: 'doc_1' }) })
      ),
      http.get('/api/documents/:id/review/meeting', async () => {
        reads += 1
        const served = meeting
        if (reads > 1) await new Promise<void>((resolve) => answers.push(resolve))
        return HttpResponse.json({ meeting: served, records: [], minutes: [], proposal: null })
      }),
      http.patch('/api/documents/:id/review/meeting', () => {
        meeting = OUTSIDER_PRESENT.meeting
        return HttpResponse.json({ meeting })
      })
    )
    const room = scriptedRoom()
    const drawn: string[][] = []
    const { result } = renderHook(() => {
      const review = useDocumentReview('doc_1', { enabled: true, transport: room.transport })
      drawn.push(review.annotations.map((annotation) => annotation.id))
      return review
    })
    await waitFor(() => expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(['office']))
    room.send({
      kind: 'event',
      event: { kind: 'annotations.changed', annotationIds: ['office'], change: 'updated', actor: { ...ANNA } },
    })
    await waitFor(() => expect(answers).toHaveLength(1))
    await act(() => result.current.meeting.setPresent(['guest_lena']))
    await waitFor(() => expect(answers).toHaveLength(2))
    const afterWrite = drawn.length

    act(() => answers[0]?.())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(drawn.slice(afterWrite).flat()).toEqual([])
    act(() => answers[1]?.())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))

    expect(result.current.meeting.hiding).toBe(true)
    expect(drawn.slice(afterWrite).flat()).toEqual([])
  })

  it("shows a colleague's record that came in just before my own change to the meeting", async () => {
    const running = { ...OUTSIDER_PRESENT.meeting, people: [] }
    let records: unknown[] = []
    let answerRead: (() => void) | null = null
    let reads = 0
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json(listBody({ annotations: [view({ id: 'office', documentId: 'doc_1' })], canMeet: true }))
      ),
      http.get('/api/documents/:id/annotations/:annotationId', () =>
        HttpResponse.json({ annotation: view({ id: 'office', documentId: 'doc_1' }) })
      ),
      http.get('/api/documents/:id/review/meeting', async () => {
        reads += 1
        const served = records
        if (reads === 2) await new Promise<void>((resolve) => (answerRead = resolve))
        return HttpResponse.json({ meeting: running, records: served, minutes: [], proposal: null })
      }),
      http.patch('/api/documents/:id/review/meeting', () => HttpResponse.json({ meeting: running }))
    )
    const room = scriptedRoom()
    const { result } = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport: room.transport }))
    await waitFor(() => expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(['office']))

    records = [ANNAS_RECORD]
    room.send({
      kind: 'event',
      event: { kind: 'annotations.changed', annotationIds: ['office'], change: 'updated', actor: { ...ANNA } },
    })
    await waitFor(() => expect(answerRead).not.toBeNull())
    await act(() => result.current.meeting.setPresent([]))
    act(() => answerRead?.())

    await waitFor(() => expect(result.current.meeting.recordOf('office')?.decision).toBe('Bleibt so.'))
  })

  it('reads the meeting again when a colleague changes it, so an outsider they mark present hides office-only marks here too', async () => {
    let meeting = ABSENT_OUTSIDER
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json(listBody({ annotations: [view({ id: 'office', documentId: 'doc_1' })], canMeet: true }))
      ),
      http.get('/api/documents/:id/review/meeting', () => HttpResponse.json({ meeting, records: [], minutes: [], proposal: null }))
    )
    const room = scriptedRoom()
    const { result } = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport: room.transport }))
    await waitFor(() => expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(['office']))

    meeting = OUTSIDER_PRESENT.meeting
    room.send({
      kind: 'event',
      event: { kind: 'annotations.changed', annotationIds: [], change: 'updated', actor: { ...ANNA } },
    })

    await waitFor(() => expect(result.current.meeting.hiding).toBe(true))
    expect(result.current.annotations).toEqual([])
  })

  it('reads the meeting again when the tab comes back, so a guest marked present meanwhile hides office-only marks', async () => {
    let meeting = ABSENT_OUTSIDER
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json(listBody({ annotations: [view({ id: 'office', documentId: 'doc_1' })], canMeet: true }))
      ),
      http.get('/api/documents/:id/review/meeting', () => HttpResponse.json({ meeting, records: [], minutes: [], proposal: null }))
    )
    const room = scriptedRoom()
    const { result } = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport: room.transport }))
    await waitFor(() => expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(['office']))

    meeting = OUTSIDER_PRESENT.meeting
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(() => expect(result.current.meeting.hiding).toBe(true))
    expect(result.current.annotations).toEqual([])
  })

  it('shows office-only marks when the meeting state cannot be read', async () => {
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json(listBody({ annotations: [view({ id: 'office', documentId: 'doc_1' })], canMeet: true }))
      ),
      http.get('/api/documents/:id/review/meeting', () => HttpResponse.json({}, { status: 500 }))
    )
    const room = scriptedRoom()
    const { result } = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport: room.transport }))
    await waitFor(() => expect(result.current.annotations.map((annotation) => annotation.id)).toEqual(['office']))
  })

  it('puts a mark saved after the pane moved on nowhere: not on the next document, and not selected', async () => {
    let answerSave: (() => void) | null = null
    server.use(
      http.get('/api/documents/:id/annotations', () => HttpResponse.json({ annotations: [], canAnnotate: true })),
      http.post('/api/documents/:id/annotations', async () => {
        await new Promise<void>((resolve) => (answerSave = resolve))
        return HttpResponse.json({ annotation: view({ id: 'late', documentId: 'doc_1', body: 'Auf Dokument A' }) }, { status: 201 })
      })
    )
    const room = scriptedRoom()
    const { result, rerender } = renderHook(({ id }) => useDocumentReview(id, { enabled: true, transport: room.transport }), {
      initialProps: { id: 'doc_1' },
    })
    await waitFor(() => expect(result.current.load).toBe('ready'))
    let saved: Promise<unknown> = Promise.resolve()
    act(() => {
      saved = result.current.create({ kind: 'defect', body: 'Auf Dokument A' }, { page: 1, shape: 'point', x: 0.4, y: 0.4, w: null, h: null })
    })

    rerender({ id: 'doc_2' })
    await waitFor(() => expect(result.current.load).toBe('ready'))
    await waitFor(() => expect(answerSave).not.toBeNull())
    act(() => answerSave?.())
    await act(() => saved)

    expect(result.current.annotations).toEqual([])
    expect(result.current.selectedId).toBeNull()
  })

  it('sends a decision held by a key to the document it was taken on, even after the pane moved on', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const patchedOn: string[] = []
    server.use(
      http.get('/api/documents/:id/annotations', ({ params }) =>
        HttpResponse.json({
          annotations: params.id === 'doc_1' ? [view({ id: 'm', documentId: 'doc_1' })] : [],
          canAnnotate: true,
        })
      ),
      http.patch('/api/documents/:id/annotations/:annotationId', ({ params }) => {
        patchedOn.push(String(params.id))
        return HttpResponse.json({ annotation: view({ id: 'm', documentId: String(params.id), status: 'resolved' }) })
      })
    )
    try {
      const room = scriptedRoom()
      const { result, rerender } = renderHook(
        ({ id }) => useDocumentReview(id, { enabled: true, transport: room.transport }),
        { initialProps: { id: 'doc_1' } }
      )
      await waitFor(() => expect(result.current.annotations).toHaveLength(1))
      act(() => {
        result.current.decide(result.current.annotations[0], 'resolved')
      })

      rerender({ id: 'doc_2' })
      await waitFor(() => expect(result.current.load).toBe('ready'))
      await act(async () => {
        vi.advanceTimersByTime(6_000)
      })

      await waitFor(() => expect(patchedOn).toEqual(['doc_1']))
      expect(result.current.annotations.map((annotation) => annotation.id)).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  describe('a decision sent early because the tab was hidden', () => {
    const decideThenHide = async (before: Partial<AnnotationView>, status: 'open' | 'resolved' | 'dismissed') => {
      const sent: unknown[] = []
      server.use(
        http.get('/api/documents/:id/annotations', () => HttpResponse.json({ annotations: [view({ id: 'm', ...before })], canAnnotate: true })),
        http.patch('/api/documents/:id/annotations/:annotationId', async ({ request }) => {
          const body = (await request.json()) as { status: AnnotationView['status'] }
          sent.push(body)
          return HttpResponse.json({ annotation: view({ id: 'm', status: body.status }) })
        })
      )
      const onFinal = vi.fn()
      const { transport } = scriptedRoom()
      const hook = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport }))
      await waitFor(() => expect(hook.result.current.annotations).toHaveLength(1))
      act(() => void hook.result.current.decide(hook.result.current.annotations[0], status, { onFinal }))
      const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      hidden.mockRestore()
      await waitFor(() => expect(sent).toHaveLength(1))
      return { ...hook, sent, onFinal }
    }

    it('is reopened by undo, also after the page was left', async () => {
      const { result, sent, onFinal, unmount } = await decideThenHide({}, 'resolved')
      unmount()
      act(() => result.current.undoDecision('m'))
      await waitFor(() => expect(sent.at(-1)).toEqual({ status: 'open', expectedStatus: 'resolved' }))
      expect(onFinal).not.toHaveBeenCalled()
    })

    it.each([
      ['a proposal accepted', { status: 'proposed' as const }, 'open' as const],
      ['a proposal dismissed', { status: 'proposed' as const }, 'dismissed' as const],
      ['a point somebody had marked done', { doneBy: 'user_2' }, 'resolved' as const],
    ])('says it is final for %s, which the server cannot put back', async (_what, before, status) => {
      const { result, sent, onFinal } = await decideThenHide(before, status)
      expect(onFinal).toHaveBeenCalledTimes(1)
      await act(async () => result.current.undoDecision('m'))
      expect(sent).toHaveLength(1)
    })
  })

  it('sends a change asked while a held decision is on its way, rather than taking back a write already sent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const sent: Array<{ status?: string; expectedStatus?: string }> = []
    let answerFirst: () => void = () => {}
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json({ annotations: [view({ id: 'm' })], canAnnotate: true })
      ),
      http.patch('/api/documents/:id/annotations/:annotationId', async ({ request }) => {
        const body = (await request.json()) as { status?: string; expectedStatus?: string }
        sent.push(body)
        if (sent.length === 1) await new Promise<void>((resolve) => (answerFirst = resolve))
        return HttpResponse.json({ annotation: view({ id: 'm', status: (body.status ?? 'open') as AnnotationView['status'] }) })
      })
    )
    try {
      const room = scriptedRoom()
      const { result } = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport: room.transport }))
      await waitFor(() => expect(result.current.annotations).toHaveLength(1))
      act(() => {
        result.current.decide(result.current.annotations[0], 'resolved')
      })
      await act(async () => {
        vi.advanceTimersByTime(6_000)
      })
      await waitFor(() => expect(sent).toHaveLength(1))

      let reopened: Promise<unknown> = Promise.resolve()
      act(() => {
        reopened = result.current.update('m', { status: 'open', expectedStatus: 'resolved' })
      })
      answerFirst()
      await act(async () => {
        await reopened
      })
      expect(sent).toEqual([
        { status: 'resolved', expectedStatus: 'open' },
        { status: 'open', expectedStatus: 'resolved' },
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets only the latest re-read of a mark land: an older answer cannot bring back a mark a newer one found gone', async () => {
    const answers: Array<() => void> = []
    let reads = 0
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json({ annotations: [view({ id: 'm', body: 'Wird gelöscht' })], canAnnotate: true })
      ),
      http.get('/api/documents/:id/annotations/:annotationId', async () => {
        reads += 1
        if (reads === 1) {
          await new Promise<void>((resolve) => answers.push(resolve))
          return HttpResponse.json({ annotation: view({ id: 'm', body: 'Wird gelöscht' }) })
        }
        return HttpResponse.json({ error: 'Not found', code: 'NOT_FOUND' }, { status: 404 })
      })
    )
    const room = scriptedRoom()
    const { result } = renderHook(() => useDocumentReview('doc_1', { enabled: true, transport: room.transport }))
    await waitFor(() => expect(result.current.annotations).toHaveLength(1))
    const hint = (change: 'updated' | 'deleted') =>
      room.send({ kind: 'event', event: { kind: 'annotations.changed', annotationIds: ['m'], change, actor: { ...ANNA } } })

    hint('updated')
    await waitFor(() => expect(answers).toHaveLength(1))
    hint('deleted')
    await waitFor(() => expect(result.current.annotations).toEqual([]))

    answers[0]?.()
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(result.current.annotations).toEqual([])
  })
})
