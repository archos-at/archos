import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import type { ProjectPrimitiveValue } from '@/lib/project-profile/types'
import { ProjectIntakeWizard } from './project-intake-wizard'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

const LAST = projectIntakeDefinitionV1.stages.length - 1
const REQUIRED: Record<string, ProjectPrimitiveValue> = {
  A1: 'Test',
  A2_adr: 'Wien 1',
  A2_country: 'at',
  A2_land: 'tyrol',
  A5: ['new_build'],
}

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

function open(currentStep: number, answers: Record<string, ProjectPrimitiveValue> = {}, checks = false) {
  localStorage.setItem('intake-draft-v3-p1', JSON.stringify({ answers: { ...REQUIRED, ...answers }, currentStep }))
  return render(<ProjectIntakeWizard projectId="p1" projectName="Test" conflictCheckEnabled={checks} />)
}

const advance = () => within(screen.getByTestId('intake-bar')).getByRole('button', { name: /^(Next|Save)/ })

describe('the walk through the project questions', () => {
  const scrollIntoView = vi.fn()
  let saveAnswer: () => Promise<unknown>

  beforeEach(() => {
    localStorage.clear()
    scrollIntoView.mockClear()
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(scrollIntoView)
    saveAnswer = async () => json({}, 500)
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => (url.endsWith('/profile') ? saveAnswer() : Promise.resolve(json(projectIntakeDefinitionV1))))
    )
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('is one button in one bar from the first step to the summary, and it keeps the focus', async () => {
    const user = userEvent.setup()
    open(0)
    await screen.findByRole('heading', { level: 2 })
    const bar = screen.getByTestId('intake-bar')
    const button = advance()
    for (let step = 0; step < LAST; step += 1) {
      await user.click(button)
      expect(screen.getByText(`Step ${step + 2} of ${LAST + 1}`)).toBeInTheDocument()
      expect(screen.getByTestId('intake-bar')).toBe(bar)
      expect(button).toHaveFocus()
    }
    expect(button).toHaveAccessibleName('Save & see my standards')
    expect(button).toHaveAttribute('data-attr', 'intake-save')
  })

  it('takes the reader to the first question a refused Next still needs, as often as it is pressed', async () => {
    const user = userEvent.setup()
    localStorage.setItem('intake-draft-v3-p1', JSON.stringify({ answers: { A1: 'Test', A2_adr: 'Wien 1', A5: ['new_build'] }, currentStep: 0 }))
    render(<ProjectIntakeWizard projectId="p1" projectName="Test" />)
    await screen.findByRole('heading', { level: 2 })
    const missing = document.getElementById('q-A2_country')
    for (let press = 1; press <= 2; press += 1) {
      scrollIntoView.mockClear()
      await user.click(advance())
      expect(document.activeElement?.id).toBe('q-A2_country')
      expect(missing).toHaveAccessibleDescription()
      await waitFor(() => expect(scrollIntoView.mock.contexts).toEqual([missing?.closest('[data-unanswered]')]))
    }
    expect(screen.getByText(`Step 1 of ${LAST + 1}`)).toBeInTheDocument()
  })

  it('takes the reader to the first choice where the missing answer is one of several', async () => {
    const user = userEvent.setup()
    localStorage.setItem('intake-draft-v3-p1', JSON.stringify({ answers: { ...REQUIRED, A5: [] }, currentStep: 0 }))
    render(<ProjectIntakeWizard projectId="p1" projectName="Test" />)
    await screen.findByRole('heading', { level: 2 })
    await user.click(advance())
    const asked = projectIntakeDefinitionV1.stages[0].questions.find((question) => question.id === 'A5')
    const choices = screen.getByRole('group', { name: asked?.label })
    expect(within(choices).getAllByRole('button')[0]).toHaveFocus()
  })

  it('gives every word of the button its room from the start, and says only the one that holds', async () => {
    open(0, {}, true)
    await screen.findByRole('heading', { level: 2 })
    expect(advance()).toHaveAccessibleName('Next')
    for (const word of ['Next', 'Save & see my standards', 'Checking your answers…', 'Saving…', 'Saved'])
      expect(within(advance()).getByText(word)).toBeInTheDocument()
  })

  it('stands the bar in its place while the questions load, out of reach', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    open(0)
    const bar = screen.getByTestId('intake-bar')
    expect(bar.closest('[inert]')).not.toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('brings a new step to its beginning, and leaves the page alone when it opens', async () => {
    const user = userEvent.setup()
    open(1)
    await screen.findByRole('heading', { level: 2 })
    expect(scrollIntoView).not.toHaveBeenCalled()
    await user.click(advance())
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' })
  })

  it('hands the focus to the step when the control that brought it is gone', async () => {
    const user = userEvent.setup()
    open(LAST)
    await user.click((await screen.findAllByRole('button', { name: 'Edit' }))[0])
    const heading = screen.getByRole('heading', { level: 2, name: projectIntakeDefinitionV1.stages[0].title })
    expect(heading).toHaveFocus()
  })

  it('takes a held Enter for one press', async () => {
    open(1)
    await screen.findByRole('heading', { level: 2 })
    const repeat = createEvent.keyDown(advance(), { key: 'Enter', repeat: true })
    fireEvent(advance(), repeat)
    expect(repeat.defaultPrevented).toBe(true)
    const press = createEvent.keyDown(advance(), { key: 'Enter' })
    fireEvent(advance(), press)
    expect(press.defaultPrevented).toBe(false)
  })

  it('leaves "Skip the rest" in its place once nothing is left, with the focus on Next', async () => {
    const user = userEvent.setup()
    open(1)
    const skip = await screen.findByRole('button', { name: 'Skip the rest' })
    await user.click(skip)
    await waitFor(() => expect(skip).toBeDisabled())
    expect(skip).toBeInTheDocument()
    expect(advance()).toHaveFocus()
  })

  it('holds the save in its place while there is something to check, and shows it', async () => {
    const user = userEvent.setup()
    open(LAST, { 'E1@bldg1': 'gas' }, true)
    await screen.findByRole('heading', { level: 2 })
    const save = advance()
    await user.click(save)
    const panel = await screen.findByRole('region', { name: 'A couple of things to check' })
    expect(panel).toHaveFocus()
    expect(scrollIntoView.mock.contexts).toContain(panel)
    expect(advance()).toBe(save)
    expect(save).toHaveAttribute('aria-disabled', 'true')
  })

  it('keeps what was pressed while "Save anyway" works, and says beside the buttons that it failed', async () => {
    const user = userEvent.setup()
    let answer: (value: unknown) => void = () => {}
    saveAnswer = () => new Promise((resolve) => (answer = resolve))
    open(LAST, { 'E1@bldg1': 'gas' }, true)
    await screen.findByRole('heading', { level: 2 })
    await user.click(advance())
    const anyway = await screen.findByRole('button', { name: 'Save anyway' })
    await user.click(anyway)
    await waitFor(() => expect(anyway).toHaveAttribute('aria-busy', 'true'))
    expect(anyway).toBeInTheDocument()
    expect(anyway).toHaveFocus()

    await act(async () => answer(json({}, 500)))
    expect(await within(screen.getByTestId('intake-bar')).findByText(/could not save the project profile/)).toBeInTheDocument()
    expect(anyway).toBeInTheDocument()
    expect(anyway).not.toHaveAttribute('aria-busy')
  })
})
