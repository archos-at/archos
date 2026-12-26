import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { INTAKE_READY } from '@/app/dev/_fixtures/project-intake'
import { PROFILE_REVIEW } from '@/app/dev/_fixtures/project-setup-profile'
import { READING_READY } from '@/app/dev/_fixtures/project-setup-reading'
import type { IntakeView } from '@/lib/project-intake/types'
import { questionRound } from '../../lib/question-round'
import { DoneFooter, DoneStep } from './done-step'

const onAsk = vi.fn()
const setup = (view: IntakeView, starters = view.start?.starters ?? []) =>
  render(<DoneStep view={view} projectName="Aufstockung Lacknergasse" starters={starters} onAsk={onAsk} />)

describe('DoneStep', () => {
  beforeEach(() => vi.clearAllMocks())

  it('asks a first question about a named file with one press', async () => {
    setup(READING_READY)
    const questions = within(screen.getByTestId('setup-done-questions')).getAllByRole('button')
    expect(questions).toHaveLength(3)
    await userEvent.click(questions[0])
    expect(onAsk).toHaveBeenCalledWith(expect.stringContaining('Baubescheid Lacknergasse.pdf'))
  })

  it('takes a typed question, and none that is empty', async () => {
    setup(READING_READY, [])
    expect(screen.queryByTestId('setup-done-questions')).toBeNull()
    const field = screen.getByRole('textbox', { name: 'Your question about the project' })
    await userEvent.type(field, '   {Enter}')
    expect(onAsk).not.toHaveBeenCalled()
    await userEvent.type(field, 'Wie hoch ist das Haus?{Enter}')
    expect(onAsk).toHaveBeenCalledWith('Wie hoch ist das Haus?')
  })

  it('draws the building with its storeys, and names what is known beside it', () => {
    setup(PROFILE_REVIEW)
    expect(screen.getByRole('img', { name: 'Diagram with 6 storeys above ground' })).toBeInTheDocument()
    const sheet = screen.getByTestId('setup-done-sheet')
    expect(sheet).toHaveTextContent('Aufstockung Lacknergasse')
    expect(sheet).toHaveTextContent('GK 5')
  })

  it('draws no building it does not know, and leaves out what is not known', () => {
    setup({ ...INTAKE_READY, derivations: [], applicableLaw: undefined })
    expect(screen.queryByTestId('setup-done-section')).toBeNull()
    expect(screen.queryByText('Building class')).toBeNull()
    expect(screen.queryByText('Applies')).toBeNull()
  })
})

describe('DoneFooter', () => {
  it('says how many questions are open, with the way to them, and leads to the project', async () => {
    const onAnswer = vi.fn()
    const onLeave = vi.fn()
    render(<DoneFooter view={INTAKE_READY} onAnswer={onAnswer} onLeave={onLeave} />)
    expect(screen.getByTestId('setup-done-footer')).toHaveTextContent(`${questionRound(INTAKE_READY).openIds.length} questions are still open.`)
    await userEvent.click(screen.getByRole('button', { name: 'Answer now' }))
    expect(onAnswer).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'To the project' }))
    expect(onLeave).toHaveBeenCalledTimes(1)
  })
})
