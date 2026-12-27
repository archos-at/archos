// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { ChatThinking } from './ChatThinking'
import { useLayoutStore } from '@/features/layout/store'
import { MOCKUP_QUESTION, foldScene, mockupCitations, mockupScene } from '@/test-utils/work-list-scenes'
import { header, oibSources, tEn } from './chat-thinking.fixtures'

const motionPref = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => motionPref.reduced }))

describe('ChatThinking', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useLayoutStore.setState({ showTechnicalReasoning: false })
    motionPref.reduced = false
  })

  describe('source fan-out', () => {
    test('a still-running turn never reports a source as unused', async () => {
      const user = userEvent.setup()
      const steps = [
        oibSources([{ name: 'OIB-RL_2_Brandschutz.pdf', detail: 'p.12' }]),
      ]

      const { rerender } = render(<ChatThinking steps={steps} isThinking={true} />)
      await user.click(screen.getByText(/^Reasoning( ·|$)/))
      expect(screen.queryByText(/retrieved, not cited/)).not.toBeInTheDocument()

      rerender(<ChatThinking steps={steps} isThinking={false} />)
      expect(screen.getByText(tEn('thinking.node.uncited.name', { count: 1 }))).toBeInTheDocument()
    })

    test('renders per-document source cards from traceLanes', async () => {
      const user = userEvent.setup()
      const steps = [
        oibSources([
                { name: 'OIB-RL_2_Brandschutz.pdf', detail: 'p.12' },
                { name: 'OIB-RL_2_Brandschutz.pdf', detail: 'p.18' },
              ]),
      ]

      render(<ChatThinking steps={steps} isThinking={false} />)

      expect(header().getByText(/^Reasoning ·/)).toHaveTextContent('Reasoning · 1 source')

      await user.click(screen.getByText(/^Reasoning( ·|$)/))

      const fold = screen.getByRole('button', {
        name: `${tEn('thinking.node.uncited.name', { count: 1 })} OIB-Richtlinie 2`,
      })
      expect(fold).toHaveAttribute('aria-expanded', 'false')
      expect(fold).toHaveAccessibleDescription(tEn('thinking.node.uncited.pill'))
      await user.click(fold)

      const name = screen.getByText('OIB-Richtlinie 2')
      expect(name).toBeVisible()
      expect(name).toHaveAttribute('title', expect.stringContaining('OIB-RL_2_Brandschutz.pdf'))
      expect(screen.queryByText('OIB-RL_2_Brandschutz.pdf')).not.toBeInTheDocument()
      expect(screen.queryByText('2 hits')).not.toBeInTheDocument()
      expect(screen.getByText(/^OIB(-Richtlinie| guideline)$/)).toBeVisible()
    })
  })

  describe("the Herleitung cites with the answer's marker", () => {
    const renderSettled = () =>
      render(
        <ChatThinking
          steps={foldScene(mockupScene())}
          citations={mockupCitations()}
          answerId="answer-1"
          isThinking={false}
          defaultOpen
          userQuestion={MOCKUP_QUESTION}
        />
      )

    test('a cited source card carries a marker button, not the text „[N]“', () => {
      renderSettled()
      const groups = Array.from(document.querySelectorAll('[data-source-card-markers]'))
      expect(groups.length).toBeGreaterThan(0)
      for (const group of groups) {
        expect(group.querySelector('button[data-citation-marker]')).not.toBeNull()
        expect(group).not.toHaveTextContent(/\[\d+\]/)
      }
    })

    test('no button sits inside another button', () => {
      renderSettled()
      expect(document.querySelectorAll('button button')).toHaveLength(0)
    })

    test("a press on a card's marker is not a tap on the card", async () => {
      const user = userEvent.setup()
      renderSettled()
      const marker = document.querySelector<HTMLElement>(
        '[data-source-card-markers] button[data-citation-marker]'
      )!
      const card = marker.closest<HTMLElement>('[data-source-card]')!
      expect(card).not.toHaveAttribute('data-link')
      await user.click(marker)
      expect(card).not.toHaveAttribute('data-link', 'selected')
      await user.click(card)
      expect(card).toHaveAttribute('data-link', 'selected')
    })

    const conceptCard = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-source-card]')).find((el) =>
        /Brandschutzkonzept/.test(el.textContent ?? '')
      )!
    const pressedRows = () =>
      document.querySelectorAll('[data-testid="work-row-link"][aria-pressed="true"]')

    test('a card is a keyboard control: Tab reaches it, Enter and Space toggle it and link its rows', async () => {
      const user = userEvent.setup()
      renderSettled()
      const card = conceptCard()
      const toggle = card.querySelector<HTMLElement>('[data-source-card-toggle]')!
      expect(toggle.tagName).toBe('BUTTON')
      expect(toggle).toHaveAccessibleName(/Brandschutzkonzept/)
      expect(toggle.childElementCount).toBe(0)
      expect(toggle.parentElement?.closest('button')).toBeNull()

      for (let i = 0; i < 100 && document.activeElement !== toggle; i++) await user.tab()
      expect(toggle).toHaveFocus()
      expect(toggle).toHaveAttribute('aria-pressed', 'false')
      expect(pressedRows()).toHaveLength(0)

      await user.keyboard('{Enter}')
      expect(toggle).toHaveAttribute('aria-pressed', 'true')
      expect(card).toHaveAttribute('data-link', 'selected')
      expect(pressedRows().length).toBeGreaterThan(0)

      await user.keyboard(' ')
      expect(toggle).toHaveAttribute('aria-pressed', 'false')
      expect(card).not.toHaveAttribute('data-link')
      expect(pressedRows()).toHaveLength(0)
    })
  })
})
