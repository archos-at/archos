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

const json = (body: unknown, status = 200): Response => ({ ok: status < 400, status, json: async () => body }) as Response

const revision = (number: number, current: boolean, uploadedAt: string): SheetRevision => ({
  versionId: `v${number}`,
  number,
  current,
  titleBlock: { code: String.fromCharCode(64 + number), issuedOn: null },
  uploadedBy: 'user_anna',
  uploadedByName: 'Anna Berger',
  uploadedAt,
  currentFrom: uploadedAt,
  note: null,
  review: null,
  brought: { changes: 0, correctionsDone: 0 },
})

const ON_B = answerMessage('msg-b', [
  lookCard(mockFile.id, [lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.3, 0.1, 0.1], revision_id: 'v2' })]),
])

const UNMARKED = (id: string, timestamp: Date) =>
  answerMessage(id, [lookCard(mockFile.id, [lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.3, 0.1, 0.1] })])], 'assistant', timestamp)

const BEFORE_V3 = new Date('2026-11-20T09:00:00Z')
const AFTER_V3 = new Date('2026-12-05T09:00:00Z')

let release: () => void = () => {}
const served = vi.hoisted(() => ({ canMeasure: true, revisions: 'listed' as 'listed' | 'failing', held: true }))

let restoreLayout = () => {}
beforeEach(() => {
  looked.length = 0
  Object.assign(served, { canMeasure: true, revisions: 'listed', held: true })
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  const answered = new Promise<void>((resolve) => {
    release = resolve
  })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) {
      if (served.held) await answered
      return json({ annotations: [], canAnnotate: true, canMeasure: served.canMeasure })
    }
    if (url.split('?')[0]!.endsWith(`/documents/${mockFile.id}/revisions`)) {
      if (served.held) await answered
      if (served.revisions === 'failing') return json({ code: 'unavailable' }, 503)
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

const settled = () => new Promise((resolve) => setTimeout(resolve, 100))

async function shownWith(messages: unknown[]) {
  served.held = false
  useChatStore.setState({ currentConversation: { id: 'conv-1', messages } as never })
  render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
  await screen.findByTestId('document-view')
  await settled()
}

describe('an answer read on an older revision, while the plan is still finding out which it shows', () => {
  it('neither draws its letters nor moves the plan before the revisions are known, nor after', async () => {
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
})

describe('the revision an answer was read on, where the review measures nothing', () => {
  it('draws nothing of an answer given before the revision on screen was uploaded', async () => {
    served.canMeasure = false
    await shownWith([UNMARKED('msg-old', BEFORE_V3)])

    expect(looked).toEqual([])
    expect(screen.queryByTestId('plan-answer-1')).toBeNull()
  })

  it('draws an answer given on the revision on screen', async () => {
    served.canMeasure = false
    await shownWith([UNMARKED('msg-new', AFTER_V3)])

    expect(await screen.findByTestId('plan-answer-1')).toBeInTheDocument()
  })
})

describe('an answer whose revisions could not be read', () => {
  it('draws nothing and moves nowhere, since the revision on screen is not known', async () => {
    served.revisions = 'failing'
    await shownWith([UNMARKED('msg-unknown', AFTER_V3)])

    expect(looked).toEqual([])
    expect(screen.queryByTestId('plan-answer-1')).toBeNull()
  })
})
