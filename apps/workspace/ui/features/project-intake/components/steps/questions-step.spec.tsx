import type { ReactNode } from 'react'
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  QUESTIONS_CLOSING,
  QUESTIONS_READING,
  QUESTIONS_READY,
  QUESTIONS_TYPED_ADDRESS,
  QUESTIONS_UNREADABLE,
} from '@/app/dev/_fixtures/project-setup-questions'
import type { IntakeView } from '@/lib/project-intake/types'
import { SetupFooter, StepFooterProvider, useStepFooterChannel } from '../setup-frame'
import { QuestionsStep, questionRound } from './questions-step'
import type { SetupStepProps } from './types'

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    fileUpload: {
      acceptedTypes: '.pdf',
      acceptedMimeTypes: ['application/pdf'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const onDecide = vi.fn()
const onFiles = vi.fn()
const onNext = vi.fn()

function props(view: IntakeView, overrides: Partial<SetupStepProps> = {}): SetupStepProps {
  return {
    view,
    projectId: view.projectId,
    busy: false,
    canDecide: true,
    canUpload: true,
    uploading: false,
    onDecide,
    onFiles,
    onReread: vi.fn(),
    onNext,
    onGoTo: vi.fn(),
    ...overrides,
  }
}

function Framed({ children }: { children: ReactNode }) {
  const { channel, progress, ownsPrimary, slotRef } = useStepFooterChannel()
  return (
    <StepFooterProvider value={channel}>
      {children}
      <SetupFooter step="questions" progress={progress} ownsPrimary={ownsPrimary} slotRef={slotRef} onNext={onNext} />
    </StepFooterProvider>
  )
}

function setup(view: IntakeView, overrides: Partial<SetupStepProps> = {}) {
  return render(
    <Framed>
      <QuestionsStep {...props(view, overrides)} />
    </Framed>
  )
}

const submit = () => within(screen.getByTestId('intake-setup-footer')).getByRole('button', { name: 'Use and continue' })

const list = () => screen.getByTestId('questions-list')
const choose = (name: RegExp) => userEvent.click(within(list()).getByRole('button', { name }))

describe('questionRound', () => {
  it('lists the decisive questions, the open requests and the contradictions once, and folds every other need away', () => {
    const round = questionRound(QUESTIONS_READY)
    expect(round.questions.map((need) => need.key)).toEqual([
      'gfa_above_ground@bldg1',
      'units_over_400@bldg1',
      'building_position@bldg1',
    ])
    expect(round.requests.map((request) => request.determinant)).toEqual([
      'plot',
      'heritage',
      'hazards',
      'noise',
    ])
    expect(round.contradictions.map((item) => item.key)).toEqual(['storeys_above_ground@bldg1'])
    expect(round.openIds).toEqual([
      'question:gfa_above_ground@bldg1',
      'question:units_over_400@bldg1',
      'question:building_position@bldg1',
      'contradiction:storeys_above_ground@bldg1',
      'request:plot',
      'request:heritage',
      'request:hazards',
      'request:noise',
    ])
    expect(round.settledIds).toEqual(['request:zoning'])
    expect(round.more.map((need) => need.key)).toEqual(['work_type', 'land_designation'])
  })

  it('asks the Bundesland first when the address was typed', () => {
    const round = questionRound(QUESTIONS_TYPED_ADDRESS)
    expect(round.questions.map((need) => need.key)).toEqual(['federal_state', 'work_type'])
  })
})

describe('QuestionsStep', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    onDecide.mockResolvedValue(true)
  })

  it('lists the round in its three groups, the settled document done', () => {
    setup(QUESTIONS_READY)
    expect(within(screen.getByTestId('questions-group-missing')).getAllByRole('listitem')).toHaveLength(3)
    const location = within(screen.getByTestId('questions-group-location')).getAllByRole('listitem')
    expect(location).toHaveLength(5)
    expect(location[4]).toHaveTextContent('Widmung und Bebauungsbestimmungen')
    expect(location[4]).toHaveTextContent('done')
    expect(within(screen.getByTestId('questions-group-contradiction')).getByRole('button')).toHaveTextContent(
      'Anzahl oberirdischer Geschoße (Zielzustand): 6 or 7?'
    )
  })

  it('asks one question at a time, with where it sits and why it matters', () => {
    setup(QUESTIONS_READY)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    expect(card).toHaveTextContent(/Question 1 of 9.*decides the building class/)
    expect(card).toHaveTextContent('Die Fläche entscheidet bei Gebäuden')
    expect(screen.queryByTestId('intake-question-units_over_400@bldg1')).toBeNull()
    expect(within(list()).getByRole('button', { current: true })).toHaveTextContent('Brutto-Grundfläche')
  })

  it('asks for the document the value is usually in, and says what the value is needed for', () => {
    setup(QUESTIONS_READY)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    expect(within(card).getByTestId('document-hand-in-where')).toHaveTextContent(
      'Usually found in: the title block of the submission drawings, the building description'
    )
    expect(within(card).queryByTestId('unreadable-sources')).toBeNull()
  })

  it('names the files that should hold the value but could not be read, and still takes an upload or an answer', async () => {
    setup(QUESTIONS_UNREADABLE)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    const unreadable = within(card).getByTestId('unreadable-sources')
    expect(unreadable).toHaveTextContent(
      'Could not be read: EP_Plankopf_Einreichung.pdf. Upload a readable copy or enter the value.'
    )
    expect(unreadable).toHaveTextContent(
      'Read only in part: Baubeschreibung_Scan.pdf. Upload a readable copy or enter the value.'
    )
    const file = new File(['%PDF'], 'EP_Plankopf_lesbar.pdf', { type: 'application/pdf' })
    await userEvent.upload(within(card).getByTestId('document-hand-in-input'), file)
    expect(onFiles).toHaveBeenCalledWith([file])
  })

  it('names an unreadable file even to a reader who may not upload', () => {
    setup(QUESTIONS_UNREADABLE, { canUpload: false })
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    expect(within(card).getByTestId('unreadable-sources')).toBeInTheDocument()
    expect(within(card).queryByTestId('document-hand-in')).toBeNull()
  })

  it('answers with the typed number, only once there is one, and moves on with the value in the list', async () => {
    setup(QUESTIONS_READY)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    const answer = submit()
    expect(answer).toBeDisabled()
    await userEvent.type(within(card).getByRole('spinbutton'), '1250')
    await userEvent.click(answer)
    expect(onDecide).toHaveBeenCalledWith([{ key: 'gfa_above_ground@bldg1', action: 'answer', value: 1250 }])
    expect(await screen.findByTestId('intake-question-units_over_400@bldg1')).toHaveTextContent('Question 2 of 9')
    const done = within(screen.getByTestId('questions-group-missing')).getAllByRole('listitem')[0]
    expect(done).toHaveTextContent('1,250')
    expect(done).toHaveTextContent('done')
  })

  it('stays on the question when the answer did not go through', async () => {
    onDecide.mockResolvedValue(false)
    setup(QUESTIONS_READY)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    await userEvent.type(within(card).getByRole('spinbutton'), '1250')
    await userEvent.click(submit())
    expect(screen.getByTestId('intake-question-gfa_above_ground@bldg1')).toBeInTheDocument()
  })

  it('answers a yes/no question with a boolean', async () => {
    setup(QUESTIONS_READY)
    await choose(/Nutzungseinheiten/)
    const card = screen.getByTestId('intake-question-units_over_400@bldg1')
    await userEvent.click(within(card).getByRole('button', { name: 'No' }))
    await userEvent.click(submit())
    expect(onDecide).toHaveBeenCalledWith([{ key: 'units_over_400@bldg1', action: 'answer', value: false }])
  })

  it("answers a select question with the option's token", async () => {
    setup(QUESTIONS_READY)
    await choose(/Gebäudestellung/)
    const card = screen.getByTestId('intake-question-building_position@bldg1')
    await userEvent.click(within(card).getByRole('combobox'))
    await userEvent.click(await screen.findByRole('option', { name: 'Reihenhaus' }))
    await userEvent.click(submit())
    expect(onDecide).toHaveBeenCalledWith([{ key: 'building_position@bldg1', action: 'answer', value: 'terraced' }])
  })

  it('records „Weiß ich nicht“ as unknown, and moves on', async () => {
    setup(QUESTIONS_READY)
    await userEvent.click(screen.getByRole('button', { name: /^Brutto-Grundfläche.*: I don't know/ }))
    expect(onDecide).toHaveBeenCalledWith([{ key: 'gfa_above_ground@bldg1', action: 'unknown' }])
    expect(await screen.findByTestId('intake-question-units_over_400@bldg1')).toBeInTheDocument()
    expect(within(screen.getByTestId('questions-group-missing')).getAllByRole('listitem')[0]).toHaveTextContent('not known')
  })

  describe('a document the location asks for', () => {
    it('takes its values stated directly', async () => {
      setup(QUESTIONS_READY)
      await choose(/Grundstück, Fläche und Einlagezahl/)
      await userEvent.type(within(screen.getByTestId('intake-need-plot_register_number')).getByRole('textbox'), 'EZ 1234')
      await userEvent.click(submit())
      expect(onDecide).toHaveBeenCalledWith([{ key: 'plot_register_number', action: 'answer', value: 'EZ 1234' }])
    })

    it('marks every open value as not known in one decision', async () => {
      setup(QUESTIONS_READY)
      await choose(/Grundstück, Fläche und Einlagezahl/)
      await userEvent.click(screen.getByRole('button', { name: "Grundstück, Fläche und Einlagezahl: I don't know" }))
      expect(onDecide).toHaveBeenCalledWith([
        { key: 'plot_register_number', action: 'unknown' },
        { key: 'plot_area', action: 'unknown' },
      ])
    })

    it('says the documents follow once the Bundesland is known', async () => {
      setup(QUESTIONS_TYPED_ADDRESS)
      expect(screen.getByTestId('intake-question-federal_state')).toBeInTheDocument()
      await choose(/Grundstück, Fläche und Einlagezahl/)
      expect(screen.getByTestId('document-request-plot')).toHaveTextContent('called for by the location')
    })
  })

  describe('a contradiction', () => {
    it('confirms the value picked, at its index', async () => {
      setup(QUESTIONS_READY)
      await choose(/6 or 7/)
      const card = screen.getByTestId('intake-contradiction-storeys_above_ground@bldg1')
      expect(card).toHaveTextContent(/Question 4 of 9.*decides the building class/)
      const answer = submit()
      expect(answer).toBeDisabled()
      await userEvent.click(within(card).getByRole('radio', { name: /7/ }))
      await userEvent.click(answer)
      expect(onDecide).toHaveBeenCalledWith([{ key: 'storeys_above_ground@bldg1', action: 'confirm', alternativeIndex: 0 }])
    })

    it('confirms the value on the profile without an index', async () => {
      setup(QUESTIONS_READY)
      await choose(/6 or 7/)
      const card = screen.getByTestId('intake-contradiction-storeys_above_ground@bldg1')
      await userEvent.click(within(card).getByRole('radio', { name: /6/ }))
      await userEvent.click(submit())
      expect(onDecide).toHaveBeenCalledWith([{ key: 'storeys_above_ground@bldg1', action: 'confirm' }])
    })

    it('can be put off: nothing is decided, the round goes on', async () => {
      setup(QUESTIONS_READY)
      await choose(/6 or 7/)
      await userEvent.click(screen.getByRole('button', { name: /: decide later$/ }))
      expect(onDecide).not.toHaveBeenCalled()
      expect(screen.getByTestId('document-request-plot')).toBeInTheDocument()
    })
  })

  it('counts a question as done when it leaves the review', () => {
    const { rerender } = setup(QUESTIONS_READY)
    const answered = { ...QUESTIONS_READY, questions: QUESTIONS_READY.questions.slice(1) }
    rerender(
      <Framed>
        <QuestionsStep {...props(answered)} />
      </Framed>
    )
    expect(within(screen.getByTestId('questions-group-missing')).getAllByRole('listitem')[0]).toHaveTextContent('done')
    expect(screen.getByTestId('intake-question-units_over_400@bldg1')).toHaveTextContent('Question 2 of 9')
  })

  it('says the round follows the reading, and still takes answers', () => {
    setup(QUESTIONS_READING)
    expect(screen.getAllByTestId('questions-reading-note')[0]).toBeInTheDocument()
    expect(screen.getByTestId('document-request-plot')).toBeInTheDocument()
  })

  it('asks a past project only its Bundesland, and requests no document', () => {
    setup(QUESTIONS_CLOSING)
    expect(screen.getAllByTestId('questions-closing-note')[0]).toBeInTheDocument()
    expect(screen.getByTestId('intake-question-federal_state')).toHaveTextContent('Question 1 of 1')
    expect(screen.queryByTestId('questions-group-location')).toBeNull()
  })
})
