import { render, screen, within } from '@/test-utils'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { ChatThinking } from './ChatThinking'
import { useLayoutStore } from '@/features/layout/store'
import { MOCKUP_QUESTION, foldScene, mockupCitations, mockupScene } from '@/test-utils/work-list-scenes'

const motionPref = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => motionPref.reduced }))

describe('ChatThinking', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useLayoutStore.setState({ showTechnicalReasoning: false })
    motionPref.reduced = false
  })

  describe('reasoning chain nodes', () => {
    test('the last card is „Grundlagen · Entwurf“: the cited law, what supports it, and what stayed open', () => {
      render(
        <ChatThinking
          steps={foldScene(mockupScene())}
          citations={mockupCitations()}
          isThinking={false}
          defaultOpen
          userQuestion={MOCKUP_QUESTION}
        />
      )
      expect(screen.getByText('Basis · Draft')).toBeVisible()
      expect(screen.getByText('Legal basis')).toBeVisible()
      const lines = screen.getAllByTestId('basis-group')
      expect(lines[0]).toHaveTextContent('1 OIB-Richtlinie 2, Ausgabe Mai 2023, Sec. 3.1.1')
      expect(
        within(lines[0]!).getByRole('button', { name: /^Source 1:/ })
      ).toHaveAttribute('data-citation-marker', '1')
      expect(screen.getByText('Supported by')).toBeVisible()
      expect(lines[1]).toHaveTextContent('2 Einreichplan EG, p. 2')
      expect(within(lines[1]!).getByRole('button', { name: /^Source 2:/ })).toBeVisible()
      expect(lines[0]).not.toHaveTextContent('[1]')
      const open = screen.getByTestId('basis-open')
      expect(open).toHaveTextContent(/OIB.Richtlinie 2, Ausgabe Mai 2023\b.*Brandabschnitt Tiefgarage/)
      expect(open).not.toHaveTextContent(/OIB.RL 2/)
      expect(document.body).not.toHaveTextContent(/proven|No information found/i)
    })

    test('a document cited fourteen times wraps its numbers and keeps its name readable', () => {
      const [law] = mockupCitations()
      render(
        <ChatThinking
          steps={foldScene(mockupScene())}
          citations={Array.from({ length: 14 }, (_, i) => ({
            ...law!,
            id: `law-${i + 1}`,
            citationKey: `${law!.fileName}, p.${i + 1}`,
            page: i + 1,
            number: i + 1,
          }))}
          isThinking={false}
          defaultOpen
          userQuestion={MOCKUP_QUESTION}
        />
      )
      const line = within(screen.getAllByTestId('basis-group')[0]!)
      const markers = line.getAllByRole('button', { name: /^Source \d+:/ })
      expect(markers.map((marker) => marker.textContent)).toEqual(Array.from({ length: 14 }, (_, i) => String(i + 1)))
      const numbers = markers[0]!.closest('[data-citation-markers]')!
      expect(numbers).toHaveClass('flex-wrap', 'max-w-full')
      expect(numbers.parentElement).toHaveClass('flex-wrap')
      expect(line.getByText(/^OIB-Richtlinie 2, Ausgabe Mai 2023/)).toHaveClass('basis-48', 'grow')
    })
  })
})
