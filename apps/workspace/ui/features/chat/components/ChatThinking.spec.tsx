// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { act, render, screen, within } from '@/test-utils'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { ChatThinking } from './ChatThinking'
import { useLayoutStore } from '@/features/layout/store'
import { storedStep } from '@/test-utils/wire-v2-steps'
import { PRODUCT_NAME } from '@/lib/brand'
import { createStep, header, tEn } from './chat-thinking.fixtures'

const motionPref = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => motionPref.reduced }))

describe('ChatThinking', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useLayoutStore.setState({ showTechnicalReasoning: false })
    motionPref.reduced = false
  })

  describe('the header from the send to the settle', () => {
    test('while the answer streams it stays live, names the panel, and its icon keeps spinning', () => {
      const { container } = render(<ChatThinking steps={[createStep()]} isThinking answering />)

      expect(screen.getByLabelText('Thinking in progress')).toBeInTheDocument()
      expect(screen.getByText('Reasoning')).toBeInTheDocument()
      expect(header().queryByText('Working on a response …')).not.toBeInTheDocument()
      expect(container.querySelector('[data-slot="spinner"]')).not.toBeNull()
    })

    test('a new status takes its place at once: nothing beside it slides or is wiped open', () => {
      const animated = vi.fn(() => ({ cancel: vi.fn(), playState: 'finished' }))
      const own = Element.prototype.animate
      Element.prototype.animate = animated as unknown as Element['animate']
      const width = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return { width: (this.textContent ?? '').length * 7, height: 20 } as DOMRect
      })
      try {
        const { rerender } = render(<ChatThinking steps={[createStep()]} isThinking />)
        rerender(<ChatThinking steps={[createStep()]} isThinking={false} />)
        const moved = (animated.mock.calls as unknown as [Keyframe[]][]).filter(([frames]) => /clipPath|translate/.test(JSON.stringify(frames)))
        expect(moved).toEqual([])
      } finally {
        width.mockRestore()
        Element.prototype.animate = own
      }
    })

    test('says the running step alone, and what it came to once the answer begins', () => {
      const { rerender } = render(<ChatThinking steps={[createStep()]} isThinking />)
      const summary = () => document.querySelector('[data-derivation-label]')!.parentElement!
      expect(document.querySelector('[data-derivation-activity]')).toBeInTheDocument()
      expect(summary()).toHaveClass('hidden')

      rerender(<ChatThinking steps={[createStep()]} isThinking answering />)
      expect(summary()).not.toHaveClass('hidden')
    })

    test('a stopped turn shows „Stopped", never the green check', () => {
      render(<ChatThinking steps={[createStep()]} isThinking={false} isStopped />)

      expect(screen.getByText('Stopped')).toBeInTheDocument()
      expect(screen.queryByText('Done')).not.toBeInTheDocument()
    })

    test('the timer counts from the question, so a late mount does not restart it', () => {
      const since = new Date(Date.now() - 18_000)
      render(<ChatThinking steps={[createStep()]} isThinking since={since} />)

      expect(screen.getByText('18s')).toBeInTheDocument()
    })

    test('no clock in an ordinary wait, nor once the answer reads', () => {
      const early = render(<ChatThinking steps={[createStep()]} isThinking since={new Date(Date.now() - 12_000)} />)
      expect(screen.queryByText('12s')).not.toBeInTheDocument()
      early.unmount()

      render(<ChatThinking steps={[createStep()]} isThinking answering since={new Date(Date.now() - 18_000)} />)
      expect(screen.queryByText('18s')).not.toBeInTheDocument()
    })

    test('a long answer keeps the time it took once it is done, a quick one shows none', () => {
      const long = render(<ChatThinking steps={[createStep()]} isThinking={false} answerDurationMs={95_000} />)
      expect(screen.getByText('1:35')).toBeInTheDocument()
      long.unmount()

      render(<ChatThinking steps={[createStep()]} isThinking={false} answerDurationMs={9_000} />)
      expect(screen.queryByText('9s')).not.toBeInTheDocument()
    })

    test('each phrase holds long enough to be read before the next one replaces it', () => {
      vi.useFakeTimers()
      const searching = (round: number, query: string) =>
        storedStep({ id: `status:retrieval:${round}`, kind: 'retrieval', round, key: 'status.retrieval.withQuery', values: { corpus: 'knowledge', query } })
      const first = [searching(0, 'Fluchtweg')]
      const { rerender } = render(<ChatThinking steps={first} userQuestion="Wo müssen die Fluchtwege hin?" isThinking />)
      rerender(<ChatThinking steps={[...first, searching(1, 'Brandabschnitt')]} userQuestion="Wo müssen die Fluchtwege hin?" isThinking />)
      expect(header().queryByText('Searching for “Brandabschnitt” …')).not.toBeInTheDocument()

      act(() => vi.advanceTimersByTime(1200))
      expect(header().getByText('Searching for “Brandabschnitt” …')).toBeInTheDocument()
      vi.useRealTimers()
    })

    test('the trigger is named by the phase, not the per-step phrase, which is never announced', () => {
      const steps = [
        storedStep({
          id: 'status:retrieval:0',
          kind: 'retrieval',
          round: 0,
          key: 'status.retrieval.withQuery',
          values: { corpus: 'knowledge', query: 'Fluchtweg' },
        }),
      ]
      render(<ChatThinking steps={steps} isThinking />)

      const trigger = screen.getAllByRole('button')[0]
      expect(trigger).toHaveAccessibleName(/^Thinking in progress · Reasoning\u00A0· 1\sstep$/)
      const status = screen.getAllByRole('status').find((el) => el.getAttribute('aria-live') === 'polite')
      expect(status).toHaveTextContent('Thinking in progress')
      expect(status).not.toHaveTextContent('Fluchtweg')
    })
  })

  describe('status header', () => {
    test('shows the newest turn event the backend reported, in the reader\'s words', () => {
      const steps = [
        storedStep({
          id: 'status:retrieval:0',
          kind: 'retrieval',
          round: 0,
          key: 'status.retrieval.withQuery',
          values: { corpus: 'knowledge', query: 'Fluchtweg' },
        }),
        createStep({ id: 'tool:1', tool: 'knowledge_search' }),
      ]

      render(<ChatThinking steps={steps} userQuestion="Wo müssen die Fluchtwege hin?" isThinking={true} />)

      expect(screen.getByText('Searching for “Fluchtweg” …')).toBeInTheDocument()
    })

    test.each([
      ['handed_off', tEn('thinking.handedOff')],
      ['refused', 'Not handled'],
      ['failed', 'Failed'],
    ] as const)('a turn that ended %s is not „Done"', (endedAs, word) => {
      render(<ChatThinking steps={[createStep()]} isThinking={false} endedAs={endedAs} />)

      const trigger = screen.getByRole('button')
      expect(within(trigger).getByText(word)).toBeInTheDocument()
      expect(trigger).not.toHaveAccessibleName(/Done/)
    })

    test('isThinking takes priority over isInterrupted', () => {
      const steps = [createStep()]

      render(<ChatThinking steps={steps} isThinking={true} isInterrupted={true} />)

      expect(screen.getByText('Working on a response …')).toBeInTheDocument()
      expect(screen.queryByText('Interrupted')).not.toBeInTheDocument()
    })

    test('shows the calm "checking" copy while recovery is pending, not the lost notice (FIX 3)', () => {
      const steps = [createStep()]

      render(
        <ChatThinking
          steps={steps}
          isThinking={false}
          isInterrupted={true}
          isRecoveryPending={true}
        />
      )

      expect(header().getByText('Fetching the answer')).toBeInTheDocument()
      expect(
        screen.getByText(`${PRODUCT_NAME} is still working — the answer appears here as soon as it is ready …`)
      ).toBeInTheDocument()
      expect(screen.queryByText('Interrupted')).not.toBeInTheDocument()
    })

    test('falls back to the lost/interrupted copy once recovery has settled (not pending)', () => {
      const steps = [createStep()]

      render(
        <ChatThinking
          steps={steps}
          isThinking={false}
          isInterrupted={true}
          isRecoveryPending={false}
        />
      )

      expect(header().getByText('Interrupted')).toBeInTheDocument()
      expect(
        screen.getByText('This answer was not finished.')
      ).toBeInTheDocument()
      expect(screen.queryByText('Fetching the answer')).not.toBeInTheDocument()
    })

    test('work a restart cut off says so and offers to go on', async () => {
      const onContinue = vi.fn()
      render(
        <ChatThinking steps={[createStep()]} isThinking={false} isInterrupted restarted onContinue={onContinue} />
      )

      expect(header().getByText('Interrupted')).toBeInTheDocument()
      expect(screen.getByText('A restart interrupted the work. What is already done is kept.')).toBeInTheDocument()
      act(() => screen.getByRole('button', { name: 'Continue' }).click())
      expect(onContinue).toHaveBeenCalledOnce()
    })

    test('nothing offers to go on while a finished answer is still looked for', () => {
      render(
        <ChatThinking steps={[createStep()]} isThinking={false} isInterrupted isRecoveryPending onContinue={vi.fn()} />
      )

      expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    })

    test('isWaiting takes priority over isInterrupted', () => {
      const steps = [createStep()]

      render(<ChatThinking steps={steps} isThinking={false} isWaiting={true} isInterrupted={true} />)

      expect(header().getByText('Waiting for response')).toBeInTheDocument()
      expect(screen.queryByText('Interrupted')).not.toBeInTheDocument()
    })
  })
})
