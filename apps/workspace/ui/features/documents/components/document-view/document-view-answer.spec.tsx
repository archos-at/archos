import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { useAnswerOnPlan } from '@/features/chat/lib/answer-on-plan'
import { useChatStore } from '@/features/chat/store'
import { answerMessage, lookCard, lookItem } from '../../lib/answer-places.fixtures'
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

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const ANSWER = answerMessage('msg-1', [
  lookCard(
    'doc-1',
    [
      lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.3, 0.1, 0.1] }),
      lookItem({ origin: 'answer', letter: 'B', scope: 'point', point: [0.6, 0.6] }),
    ],
    [{ page: 1, rings: [{ region: [0.1, 0.1, 0.02, 0.02], unsure: false }, { region: [0.4, 0.4, 0.02, 0.02], unsure: true }] }]
  ),
])

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: true, canMeasure: false })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
  useAnswerOnPlan.setState({ picked: null, pointed: null })
  useChatStore.setState({ currentConversation: { id: 'conv-1', messages: [ANSWER] } as never })
  useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
  useChatStore.setState({ currentConversation: null })
})

describe("the answer's places on the plan beside the chat (decision 16)", () => {
  it('letters each place the answer names and rings what a count found, dashed where unsure, in neutral ink', async () => {
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    const layer = await screen.findByTestId('plan-answer-1')

    expect(within(layer).getAllByTestId('plan-answer-letter').map((letter) => letter.textContent)).toEqual(['A', 'B'])
    expect(within(layer).getAllByTestId('plan-answer-region')).toHaveLength(1)
    const rings = within(layer).getAllByTestId('plan-answer-ring')
    expect(rings.map((ring) => ring.dataset.unsure ?? null)).toEqual([null, 'true'])
    for (const mark of [...rings, ...within(layer).getAllByTestId('plan-answer-letter')]) {
      expect(mark.className).toContain('border-paper-ink')
      expect(mark.getAttribute('style') ?? '').not.toContain('--person')
    }
  })

  it('points from a letter on the plan to the same letter in the answer, and lights the one the text points at', async () => {
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    const [a] = await screen.findAllByTestId('plan-answer-letter')
    fireEvent.click(a!)

    expect(useAnswerOnPlan.getState().pointed).toMatchObject({ messageId: 'msg-1', letter: 'A', from: 'plan' })
    expect(a).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows nothing on the full page, where the chat is not beside the view', async () => {
    useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    await screen.findByTestId('plan-frame-layer-1')
    expect(screen.queryByTestId('plan-answer-1')).toBeNull()
  })
})
