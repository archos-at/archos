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
import { PRODUCT_NAME } from '@/lib/brand'
import type { IntakeView } from '@/lib/project-intake/types'
import { SetupFooter, StepFooterProvider, useStepFooterChannel } from '../setup-frame'
import { QuestionsStep, questionRound } from './questions-step'
import type { SetupStepProps } from './types'

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    fileUpload: {
      acceptedTypes: '.pdf',
      acceptedMimeTypes: ['application/pdf'],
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

function setup(view: IntakeView, overrides: Partial<SetupStepProps> = {}) {
  return render(<QuestionsStep {...props(view, overrides)} />)
}

function Framed(step: SetupStepProps) {
  const { channel, progress, ownsPrimary, slotRef } = useStepFooterChannel()
  return (
    <StepFooterProvider value={channel}>
      <QuestionsStep {...step} />
      <SetupFooter step="questions" progress={progress} ownsPrimary={ownsPrimary} slotRef={slotRef} onNext={onNext} />
    </StepFooterProvider>
  )
}

const list = () => screen.getByTestId('questions-list')
const choose = (name: RegExp) => userEvent.click(within(list()).getByRole('button', { name }))

describe('questionRound', () => {
  it('lists the contradictions, the decisive questions and three helpful documents once, and folds every other need away', () => {
    const round = questionRound(QUESTIONS_READY)
    expect(round.questions.map((need) => need.key)).toEqual([
      'gfa_above_ground@bldg1',
      'units_over_400@bldg1',
      'building_position@bldg1',
    ])
    expect(round.requests.map((request) => request.determinant)).toEqual(['plot', 'heritage', 'hazards'])
    expect(round.contradictions.map((item) => item.key)).toEqual(['storeys_above_ground@bldg1'])
    expect(round.entries.map((entry) => entry.group)).toEqual(['contradiction', 'missing', 'missing', 'missing', 'voluntary'])
    expect(round.openIds).toEqual([
      'contradiction:storeys_above_ground@bldg1',
      'question:gfa_above_ground@bldg1',
      'question:units_over_400@bldg1',
      'question:building_position@bldg1',
    ])
    expect(round.more.map((need) => need.key)).toEqual([
      'plot_register_number',
      'plot_area',
      'heritage_protection@bldg1',
      'hazard_zones',
      'noise_situation',
      'work_type',
      'zoning',
    ])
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

  it('lists the contradictions first, then what is missing, then the voluntary documents as one entry', () => {
    setup(QUESTIONS_READY)
    const groups = within(list()).getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    expect(groups).toEqual(['Contradiction', 'Missing from the documents', 'Optional'])
    expect(within(screen.getByTestId('questions-group-missing')).getAllByRole('listitem')).toHaveLength(3)
    expect(within(screen.getByTestId('questions-group-voluntary')).getByRole('button')).toHaveTextContent('Documents that would help3')
    expect(within(screen.getByTestId('questions-group-contradiction')).getByRole('button')).toHaveTextContent(
      'Anzahl oberirdischer Geschoße (Zielzustand): 6 or 7?'
    )
  })

  it('asks one question at a time, with where it sits and why it matters', async () => {
    setup(QUESTIONS_READY)
    await choose(/^Brutto-Grundfläche/)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    expect(card).toHaveTextContent('Question 2 of 4 · decides the building class')
    expect(card).toHaveTextContent('Die Fläche entscheidet bei Gebäuden')
    expect(screen.queryByTestId('intake-question-units_over_400@bldg1')).toBeNull()
    expect(within(list()).getByRole('button', { current: true })).toHaveTextContent('Brutto-Grundfläche')
  })

  it('asks for the document the value is usually in, and says what the value is needed for', async () => {
    setup(QUESTIONS_READY)
    await choose(/^Brutto-Grundfläche/)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    expect(within(card).getByTestId('document-hand-in-ask')).toHaveTextContent(
      'Please upload the title block of the submission drawings or the building description. ' +
        `${PRODUCT_NAME} reads this value from it, and the value decides the building class.`
    )
    expect(within(card).queryByTestId('unreadable-sources')).toBeNull()
  })

  it('asks for the same document on a phone, inside the one target that picks the file', async () => {
    setup(QUESTIONS_READY)
    await choose(/^Brutto-Grundfläche/)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    const pick = within(card).getAllByRole('button', { name: /^Choose file for:/ }).find((button) => button.dataset.attr === 'intake-pick')
    expect(pick).toBeDefined()
    expect(within(pick as HTMLElement).getByTestId('document-hand-in-ask-phone')).toHaveTextContent(
      'Please upload the title block of the submission drawings or the building description.'
    )
    expect(pick).not.toHaveTextContent('Usually found in')
  })

  it('names the files that should hold the value but could not be read, and still takes an upload or an answer', async () => {
    setup(QUESTIONS_UNREADABLE)
    await choose(/^Brutto-Grundfläche/)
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

  it('names an unreadable file even to a reader who may not upload', async () => {
    setup(QUESTIONS_UNREADABLE, { canUpload: false })
    await choose(/^Brutto-Grundfläche/)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    expect(within(card).getByTestId('unreadable-sources')).toBeInTheDocument()
    expect(within(card).queryByTestId('document-hand-in')).toBeNull()
  })

  it('answers with the typed number, only once there is one, and moves on with the value in the list', async () => {
    setup(QUESTIONS_READY)
    await choose(/^Brutto-Grundfläche/)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    const answer = within(card).getByRole('button', { name: 'Use and continue' })
    expect(answer).toBeDisabled()
    await userEvent.type(within(card).getByRole('spinbutton'), '1250')
    await userEvent.click(answer)
    expect(onDecide).toHaveBeenCalledWith([{ key: 'gfa_above_ground@bldg1', action: 'answer', value: 1250 }])
    expect(await screen.findByTestId('intake-question-units_over_400@bldg1')).toHaveTextContent('Question 3 of 4')
    const done = within(screen.getByTestId('questions-group-missing')).getAllByRole('listitem')[0]
    expect(done).toHaveTextContent('1,250')
    expect(done).toHaveTextContent('done')
  })

  it('stays on the question when the answer did not go through', async () => {
    onDecide.mockResolvedValue(false)
    setup(QUESTIONS_READY)
    await choose(/^Brutto-Grundfläche/)
    const card = screen.getByTestId('intake-question-gfa_above_ground@bldg1')
    await userEvent.type(within(card).getByRole('spinbutton'), '1250')
    await userEvent.click(within(card).getByRole('button', { name: 'Use and continue' }))
    expect(screen.getByTestId('intake-question-gfa_above_ground@bldg1')).toBeInTheDocument()
  })

  it('answers a yes/no question with a boolean', async () => {
    setup(QUESTIONS_READY)
    await choose(/Nutzungseinheiten/)
    const card = screen.getByTestId('intake-question-units_over_400@bldg1')
    await userEvent.click(within(card).getByRole('button', { name: 'No' }))
    await userEvent.click(within(card).getByRole('button', { name: 'Use and continue' }))
    expect(onDecide).toHaveBeenCalledWith([{ key: 'units_over_400@bldg1', action: 'answer', value: false }])
  })

  it("answers a select question with the option's token", async () => {
    setup(QUESTIONS_READY)
    await choose(/Gebäudestellung/)
    const card = screen.getByTestId('intake-question-building_position@bldg1')
    await userEvent.click(within(card).getByRole('combobox'))
    await userEvent.click(await screen.findByRole('option', { name: 'Reihenhaus' }))
    await userEvent.click(within(card).getByRole('button', { name: 'Use and continue' }))
    expect(onDecide).toHaveBeenCalledWith([{ key: 'building_position@bldg1', action: 'answer', value: 'terraced' }])
  })

  it('records „Weiß ich nicht“ as unknown, and moves on', async () => {
    setup(QUESTIONS_READY)
    await choose(/^Brutto-Grundfläche/)
    await userEvent.click(screen.getByRole('button', { name: /^Brutto-Grundfläche.*: I don't know/ }))
    expect(onDecide).toHaveBeenCalledWith([{ key: 'gfa_above_ground@bldg1', action: 'unknown' }])
    expect(await screen.findByTestId('intake-question-units_over_400@bldg1')).toBeInTheDocument()
    expect(within(screen.getByTestId('questions-group-missing')).getAllByRole('listitem')[0]).toHaveTextContent('not known')
  })

  describe('the documents that would help', () => {
    const open = () => choose(/Documents that would help/)
    const row = (determinant: string) => screen.getByTestId(`document-request-${determinant}`)

    it('shows them on one list, each with one sentence why, and none as required', async () => {
      setup(QUESTIONS_READY)
      await open()
      expect(screen.getByRole('heading', { level: 1, name: 'These 3 documents would help' })).toBeInTheDocument()
      expect(screen.getByTestId('helpful-documents')).toHaveTextContent('Chosen for this project in Vienna. None of it is required.')
      expect(row('heritage')).toHaveTextContent('Ein Gebäude unter Denkmalschutz darf nur mit Bewilligung des Bundesdenkmalamts verändert werden.')
      expect(row('heritage')).not.toHaveTextContent('Ob es geschützt ist')
      expect(screen.queryByTestId('document-request-noise')).toBeNull()
    })

    it('takes the file for one, and says it is there', async () => {
      setup(QUESTIONS_READY)
      await open()
      const file = new File(['%PDF'], 'Grundbuch.pdf', { type: 'application/pdf' })
      await userEvent.upload(within(row('plot')).getByTestId('document-request-input'), file)
      expect(onFiles).toHaveBeenCalledWith([file])
      expect(row('plot')).toHaveTextContent('file handed in')
    })

    it('records „Habe ich nicht“ as unknown in one decision, and keeps the list as it was', async () => {
      const { rerender } = setup(QUESTIONS_READY)
      await open()
      await userEvent.click(within(row('plot')).getByRole('button', { name: /: I don't have it$/ }))
      expect(onDecide).toHaveBeenCalledWith([
        { key: 'plot_register_number', action: 'unknown' },
        { key: 'plot_area', action: 'unknown' },
      ])
      expect(row('plot')).toHaveTextContent('not available')
      const register = QUESTIONS_READY.locationRegister!
      const settled = register.documentRequests.map((request) => (request.determinant === 'plot' ? { ...request, satisfied: true } : request))
      rerender(<QuestionsStep {...props({ ...QUESTIONS_READY, locationRegister: { ...register, documentRequests: settled } })} />)
      expect(row('plot')).toHaveTextContent('not available')
      expect(screen.queryByTestId('document-request-noise')).toBeNull()
    })

    it('offers the row again when the answer did not go through', async () => {
      onDecide.mockResolvedValue(false)
      setup(QUESTIONS_READY)
      await open()
      await userEvent.click(within(row('plot')).getByRole('button', { name: /: I don't have it$/ }))
      expect(within(row('plot')).getByRole('button', { name: /: I don't have it$/ })).toBeInTheDocument()
    })

    it('leads on to the profile without any of them, and back to the open questions', async () => {
      render(<Framed {...props(QUESTIONS_READY)} />)
      await open()
      await userEvent.click(screen.getAllByRole('button', { name: 'Back to the questions' })[0])
      expect(screen.getByTestId('questions-list')).toBeInTheDocument()
      await open()
      await userEvent.click(screen.getAllByRole('button', { name: 'Continue to the profile' })[0])
      expect(onNext).toHaveBeenCalledTimes(1)
      expect(onDecide).not.toHaveBeenCalled()
    })

    it('names no place while none is known', async () => {
      setup(QUESTIONS_TYPED_ADDRESS)
      await open()
      expect(screen.getByTestId('helpful-documents')).toHaveTextContent('Chosen for this project. None of it is required.')
    })
  })

  describe('a contradiction', () => {
    it('confirms the value picked, at its index', async () => {
      setup(QUESTIONS_READY)
      await choose(/6 or 7/)
      const card = screen.getByTestId('intake-contradiction-storeys_above_ground@bldg1')
      expect(card).toHaveTextContent('Question 1 of 4 · decides the building class')
      const answer = within(card).getByRole('button', { name: 'Use and continue' })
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
      await userEvent.click(within(card).getByRole('button', { name: 'Use and continue' }))
      expect(onDecide).toHaveBeenCalledWith([{ key: 'storeys_above_ground@bldg1', action: 'confirm' }])
    })

    it('can be put off: nothing is decided, the round goes on', async () => {
      setup(QUESTIONS_READY)
      await choose(/6 or 7/)
      await userEvent.click(screen.getByRole('button', { name: /: decide later$/ }))
      expect(onDecide).not.toHaveBeenCalled()
      expect(screen.getByTestId('intake-question-gfa_above_ground@bldg1')).toBeInTheDocument()
    })
  })

  it('counts a question as done when it leaves the review', async () => {
    const { rerender } = setup(QUESTIONS_READY)
    await choose(/^Brutto-Grundfläche/)
    const answered = { ...QUESTIONS_READY, questions: QUESTIONS_READY.questions.slice(1) }
    rerender(<QuestionsStep {...props(answered)} />)
    expect(within(screen.getByTestId('questions-group-missing')).getAllByRole('listitem')[0]).toHaveTextContent('done')
    expect(screen.getByTestId('intake-question-units_over_400@bldg1')).toHaveTextContent('Question 3 of 4')
  })

  it('says the round follows the reading, and still takes answers', () => {
    setup(QUESTIONS_READING)
    expect(screen.getByTestId('questions-reading-note')).toBeInTheDocument()
    expect(screen.getByTestId('document-request-plot')).toBeInTheDocument()
  })

  it('asks a past project only its Bundesland, and requests no document', () => {
    setup(QUESTIONS_CLOSING)
    expect(screen.getByTestId('questions-closing-note')).toBeInTheDocument()
    expect(screen.getByTestId('intake-question-federal_state')).toHaveTextContent('Question 1 of 1')
    expect(screen.queryByTestId('questions-group-voluntary')).toBeNull()
  })
})

describe('a round without a question', () => {
  const EMPTY: IntakeView = { ...QUESTIONS_READY, contradictions: [], questions: [], locationRegister: undefined }
  const all = /documents state everything/

  it('credits the documents only once they were read through', () => {
    setup({ ...EMPTY, counts: { ...EMPTY.counts, documentsRead: 3 } })
    expect(screen.getByText(all)).toBeInTheDocument()
  })

  it.each<[string, Partial<IntakeView>, RegExp]>([
    ['the reading failed', { status: 'failed' }, /Nothing is open/],
    ['nothing was read', { counts: { ...EMPTY.counts, documentsRead: 0 } }, /Nothing is open/],
    ['the country data is not published', { setupPublished: false }, /cannot say what the classification still needs/],
  ])('claims nothing about them when %s', (_, change, words) => {
    setup({ ...EMPTY, ...change })
    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.queryByText(all)).toBeNull()
  })
})
