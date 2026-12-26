import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { READING_READY, READING_READY_SITE_UNKNOWN, READING_RUNNING } from '@/app/dev/_fixtures/project-setup-reading'
import type { IntakeView } from '@/lib/project-intake/types'
import { StartStep } from './start-step'

const onAsk = vi.fn()
const onGoTo = vi.fn()
const onDecide = vi.fn(async () => true)

const setup = (view: IntakeView, canDecide = true) =>
  render(<StartStep view={view} projectId={view.projectId} busy={false} canDecide={canDecide} onDecide={onDecide} onGoTo={onGoTo} onAsk={onAsk} />)
const site = () => screen.queryByTestId('setup-start-site')

describe('StartStep', () => {
  beforeEach(() => vi.clearAllMocks())

  it('asks a first question about a named file with one press', async () => {
    setup(READING_READY)
    const questions = within(screen.getByTestId('setup-start-questions')).getAllByRole('button')
    expect(questions).toHaveLength(3)
    await userEvent.click(questions[0])
    expect(onAsk).toHaveBeenCalledTimes(1)
    expect(onAsk).toHaveBeenCalledWith(expect.stringContaining('Baubescheid Lacknergasse.pdf'))
  })

  it('shows two when only two files give a good one, and none while there is nothing to ask', () => {
    const { unmount } = setup(READING_READY_SITE_UNKNOWN)
    expect(within(screen.getByTestId('setup-start-questions')).getAllByRole('button')).toHaveLength(2)
    unmount()
    setup({ ...READING_READY, start: undefined })
    expect(screen.queryByTestId('setup-start-questions')).toBeNull()
  })

  it('takes a question already while files are read', async () => {
    setup(READING_RUNNING)
    expect(screen.getByRole('heading', { name: 'Your documents are being read' })).toBeInTheDocument()
    expect(screen.getByText('You can ask right away. The setup stays open until everything is read.')).toBeInTheDocument()
    const field = screen.getByRole('textbox', { name: 'Your question about the project' })
    await userEvent.type(field, '   {Enter}')
    expect(onAsk).not.toHaveBeenCalled()
    await userEvent.type(field, 'Wie hoch ist das Haus?{Enter}')
    expect(onAsk).toHaveBeenCalledWith('Wie hoch ist das Haus?')
  })

  it('asks for the place only when none is known, and takes “later” for an answer', async () => {
    const { unmount } = setup(READING_READY)
    expect(site()).toBeNull()
    unmount()
    setup(READING_READY_SITE_UNKNOWN)
    expect(site()).not.toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(site()).toBeNull()
    expect(onDecide).not.toHaveBeenCalled()
  })

  it('asks the place of nobody who may not say it', () => {
    setup(READING_READY_SITE_UNKNOWN, false)
    expect(site()).toBeNull()
  })

  it('leads to the profile', async () => {
    setup(READING_READY)
    await userEvent.click(screen.getByRole('button', { name: 'View' }))
    expect(onGoTo).toHaveBeenCalledWith('profile')
  })
})
