import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { useChatStore } from '@/features/chat/store'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import { answerMessage, lookCard, lookItem } from '@/shared/cards/answer-places.fixtures'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/chat',
  useSearchParams: () => new URLSearchParams(),
}))
const looked = vi.hoisted(() => [] as unknown[])
vi.mock('./use-plan-marks', async (importOriginal) => {
  const marks = await importOriginal<typeof import('./use-plan-marks')>()
  return {
    ...marks,
    usePlanMarks: (...args: Parameters<typeof marks.usePlanMarks>) => {
      const plan = marks.usePlanMarks(...args)
      return {
        ...plan,
        look: (focus: Parameters<typeof plan.look>[0]) => {
          looked.push(focus)
          plan.look(focus)
        },
      }
    },
  }
})

const fetchedAnnotations = (): boolean =>
  vi.mocked(globalThis.fetch).mock.calls.some(([input]) => String(typeof input === 'string' || input instanceof URL ? input : input.url).endsWith('/annotations'))

const json = (body: unknown, status = 200): Response => ({ ok: status < 400, status, json: async () => body }) as Response

const revision = (number: number, current: boolean, uploadedAt: string): SheetRevision => ({
  versionId: `v${number}`,
  number,
  current,
  titleBlock: { code: String.fromCharCode(64 + number), issuedOn: null },
  uploadedBy: 'user_anna',
  uploadedByName: 'Anna Berger',
  uploadedAt,
  note: null,
  review: null,
  brought: { changes: 0, correctionsDone: 0 },
})

const ON_B = answerMessage('msg-b', [
  lookCard(mockFile.id, [lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.3, 0.1, 0.1], revision_id: 'v2' })]),
])

let release: () => void = () => {}
const annotationsRead = vi.hoisted(() => ({ fails: false }))

let restoreLayout = () => {}
beforeEach(() => {
  looked.length = 0
  annotationsRead.fails = false
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  const annotationsAnswer = new Promise<void>((resolve) => {
    release = resolve
  })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) {
      await annotationsAnswer
      if (annotationsRead.fails) return json({ code: 'unavailable' }, 503)
      return json({ annotations: [], canAnnotate: true, canMeasure: true })
    }
    if (url.split('?')[0]!.endsWith(`/documents/${mockFile.id}/revisions`)) {
      return json({
        documentId: mockFile.id,
        revisions: [revision(3, true, '2026-12-01T00:00:00Z'), revision(2, false, '2026-11-01T00:00:00Z')],
        nextCursor: null,
      })
    }
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
  useAnswerOnPlan.setState({ picked: null, pointed: null })
  useChatStore.setState({ currentConversation: { id: 'conv-1', messages: [ON_B] } as never })
  useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
  useChatStore.setState({ currentConversation: null })
})

describe('an answer read on an older revision, while the plan is still finding out which it shows', () => {
  it('neither draws its letters nor moves the plan before the review and its revisions are known, nor after', async () => {
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    await screen.findByTestId('document-view')
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(looked).toEqual([])
    expect(screen.queryByTestId('plan-answer-1')).toBeNull()

    release()
    await waitFor(() => expect(screen.getByTestId('inline-annotate')).toBeInTheDocument())
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(looked).toEqual([])
    expect(screen.queryByTestId('plan-answer-1')).toBeNull()
  })

  it('draws no letters when the review could not be read, so its revision is never known', async () => {
    annotationsRead.fails = true
    useChatStore.setState({ currentConversation: { id: 'conv-1', messages: [{ ...ON_B, id: 'msg-c' }] } as never })
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    await screen.findByTestId('document-view')
    release()
    await waitFor(() => expect(fetchedAnnotations()).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(looked).toEqual([])
    expect(screen.queryByTestId('plan-answer-1')).toBeNull()
  })
})
