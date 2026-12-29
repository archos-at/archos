import { render, screen, within } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import type { OpenQuestions } from '../hooks/use-question-drafts'
import { AskedQuestions, QuestionPanel } from './AgentQuestions'

const questions = [{ question: 'Welche Klasse?', options: [] }]

describe('AskedQuestions', () => {
  test('keeps nothing in the thread while it waits for the reader, then shows the answers', () => {
    const { rerender } = render(<AskedQuestions questions={questions} isAddressee />)
    expect(screen.queryByTestId('asked-questions')).not.toBeInTheDocument()

    rerender(<AskedQuestions questions={questions} answers="Klasse 3" isAddressee />)

    expect(screen.getByTestId('asked-questions')).toBeInTheDocument()
  })
})

describe('QuestionPanel', () => {
  const open = (at: number): OpenQuestions => ({
    id: 'q',
    at,
    total: 2,
    asked: { question: `Frage ${at + 1}`, options: [{ label: 'Ja' }] },
    draft: { picked: [], files: [], own: '' },
    files: [],
    isAnswered: false,
    write: () => {},
    addFiles: () => {},
    goTo: () => {},
    goToWords: () => {},
    pick: () => null,
    answer: () => null,
    skip: () => null,
    skipRest: () => '',
    reply: () => '',
    forget: () => {},
  })
  const answers = () => screen.getByRole('group')

  test('an answer the next question also offers keeps the keyboard focus', () => {
    const { rerender } = render(<QuestionPanel questions={open(0)} onPick={() => {}} onGoTo={() => {}} />)
    const yes = within(answers()).getByRole('button', { name: /Ja/ })
    yes.focus()

    rerender(<QuestionPanel questions={open(1)} onPick={() => {}} onGoTo={() => {}} />)

    expect(screen.getByRole('heading')).toHaveTextContent('Frage 2')
    expect(yes).toHaveFocus()
  })
})
