// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { ChatThinking } from './ChatThinking'
import { useLayoutStore } from '@/features/layout/store'
import { createStep, expandToSteps, stepList } from './chat-thinking.fixtures'

const motionPref = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => motionPref.reduced }))

describe('ChatThinking', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useLayoutStore.setState({ showTechnicalReasoning: false })
    motionPref.reduced = false
  })

  describe('one line until the reader opens it', () => {
    const files = [{ id: 'file-1', fileName: 'plan.pdf' }]

    test('a working turn, a wait and a settle all leave the panel closed', () => {
      const { rerender } = render(<ChatThinking steps={[createStep()]} isThinking messageFiles={files} />)
      expect(screen.queryByTestId('reasoning-flow')).not.toBeInTheDocument()
      rerender(<ChatThinking steps={[createStep()]} isThinking={false} isWaiting messageFiles={files} />)
      expect(screen.queryByTestId('reasoning-flow')).not.toBeInTheDocument()
      rerender(<ChatThinking steps={[createStep()]} isThinking={false} messageFiles={files} />)
      expect(screen.queryByTestId('reasoning-flow')).not.toBeInTheDocument()
    })

    test('a panel the reader opened stays open through the answer', async () => {
      const user = userEvent.setup()
      const { rerender } = render(<ChatThinking steps={[createStep()]} isThinking messageFiles={files} />)
      await user.click(screen.getByRole('button', { expanded: false }))
      expect(screen.getByTestId('reasoning-flow')).toBeInTheDocument()
      rerender(<ChatThinking steps={[createStep()]} isThinking answering messageFiles={files} />)
      rerender(<ChatThinking steps={[createStep()]} isThinking={false} messageFiles={files} />)
      expect(screen.getByTestId('reasoning-flow')).toBeInTheDocument()
    })

    test('in a narrow panel the opened work folds when the answer is there', async () => {
      const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(368)
      motionPref.reduced = true
      const user = userEvent.setup()
      const { rerender } = render(<ChatThinking steps={[createStep()]} isThinking messageFiles={files} />)
      await user.click(screen.getByRole('button', { expanded: false }))
      rerender(<ChatThinking steps={[createStep()]} isThinking answering messageFiles={files} />)
      expect(screen.getByRole('button', { expanded: true })).toBeInTheDocument()
      rerender(<ChatThinking steps={[createStep()]} isThinking={false} messageFiles={files} />)
      expect(screen.queryByRole('button', { expanded: true })).not.toBeInTheDocument()
      width.mockRestore()
    })
  })

  describe('collapse/expand toggle', () => {

    test('expands technical steps after second toggle', async () => {
      const user = userEvent.setup()
      const steps = [createStep({ kind: 'status', tool: undefined, slot: 'decision:routing' })]

      render(<ChatThinking steps={steps} />)

      await expandToSteps(user)

      expect(within(stepList()).getByText('decision:routing')).toBeVisible()
    })
  })
})
