import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@/test-utils'
import { answerOf, specApp } from '../host/spec-app'
import { useQuestionProgress } from '@/features/chat/hooks/question-progress'
import { useGivenReplies } from './given-replies'
import { QuestionCardView } from './question-card-view'

const INPUT = {
  questions: [
    { question: 'Who is it for?', options: [{ label: 'The client', recommended: true }, { label: 'The council' }] },
    { question: 'What has to be decided?' },
  ],
}

beforeEach(() => {
  useGivenReplies.setState({ given: {} })
  useQuestionProgress.setState({ open: {} })
})

const HOST = { toolInfo: { id: 7, tool: { name: 'ask-person', inputSchema: { type: 'object' as const } } } }

const show = (change: (app: ReturnType<typeof specApp>) => void = () => undefined) => {
  const spec = specApp(() => answerOf({}))
  change(spec)
  render(<QuestionCardView app={spec.app} input={INPUT} result={null} hostContext={HOST} />)
  return spec
}

const answerBoth = async () => {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /The client/ }))
  await user.type(screen.getByRole('textbox'), 'The facade{Enter}')
}

const REPLY = 'Who is it for?\nThe client\n\nWhat has to be decided?\nThe facade'

describe('the question card in another assistant', () => {
  it('sends all answers as the person’s next message, and shows them', async () => {
    const { asked, told } = show()
    await answerBoth()
    expect(asked).toEqual([REPLY])
    expect(told).toEqual([])
    expect(await screen.findByText('Answered. The conversation goes on from here.')).toBeInTheDocument()
    expect(screen.getByText('The facade')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it.each([
    ['takes no messages', (spec: ReturnType<typeof specApp>) => void (spec.app.getHostCapabilities = () => ({}))],
    ['refuses the message', (spec: ReturnType<typeof specApp>) => void (spec.app.sendMessage = vi.fn(async () => ({ isError: true })))],
  ])('tells the assistant and says where to go on when it %s', async (_, change) => {
    const { told } = show(change)
    await answerBoth()
    expect(await screen.findByText(/^Your assistant takes no answers from here/)).toBeInTheDocument()
    expect(told).toEqual([REPLY])
  })

  it('gives the answers to copy where neither way is open', async () => {
    show((spec) => {
      spec.app.getHostCapabilities = () => ({})
      spec.app.updateModelContext = vi.fn(async () => Promise.reject(new Error('unsupported')))
    })
    await answerBoth()
    expect(await screen.findByText(/^Your assistant takes no answers from here. Copy/)).toBeInTheDocument()
    expect(screen.getByText('The facade')).toBeInTheDocument()
  })

  it('stays answered when the host draws it again', async () => {
    show()
    await answerBoth()
    cleanup()
    show()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByText('The facade')).toBeInTheDocument()
  })

  it('leaves the rest to the assistant', async () => {
    const { asked } = show()
    await userEvent.click(screen.getByRole('button', { name: /^Leave all questions/ }))
    expect(asked).toEqual(['Who is it for?\nYou decide\n\nWhat has to be decided?\nYou decide'])
  })
})
