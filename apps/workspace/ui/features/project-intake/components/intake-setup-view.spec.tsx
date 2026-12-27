import { act, fireEvent, render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  INTAKE_CLOSING,
  INTAKE_COMPLETED,
  INTAKE_FAILED,
  INTAKE_READING,
  INTAKE_READY,
  INTAKE_WAITING,
} from '@/app/dev/_fixtures/project-intake'
import type { IntakeView } from '@/lib/project-intake/types'
import { defaultSetupStep, IntakeSetupView, type IntakeSetupViewProps } from './intake-setup-view'
import { QUESTIONS_READY } from '@/app/dev/_fixtures/project-setup-questions'
import { questionRound } from '../lib/question-round'
import type { SetupStepId, SetupStepProps } from './steps/types'
import { StepFooter } from './setup-frame'
import { PRODUCT_NAME } from '@/lib/brand'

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

const address = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    listeners,
    notify: () => {
      for (const listener of listeners) listener()
    },
  }
})
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useRouter: () => ({ push: vi.fn() }),
    usePathname: () => window.location.pathname,
    useSearchParams: () => {
      const search = useSyncExternalStore(
        (listener) => {
          address.listeners.add(listener)
          return () => address.listeners.delete(listener)
        },
        () => window.location.search
      )
      return new URLSearchParams(search)
    },
  }
})

vi.mock('./steps/project-step', () => ({ ProjectStep: (props: SetupStepProps) => <StubStep id="project" {...props} /> }))
vi.mock('./steps/filing-step', () => ({
  FilingStep: (props: SetupStepProps & { filing?: unknown; folder?: File[] | null }) => (
    <StubStep id="filing" {...props}>
      {props.folder ? <p>folder of {props.folder.length}</p> : null}
      {props.filing ? <p>filing given</p> : null}
    </StubStep>
  ),
}))
vi.mock('./steps/reading-step', () => ({ ReadingStep: (props: SetupStepProps) => <StubStep id="reading" {...props} /> }))
vi.mock('./steps/questions-step', () => ({ QuestionsStep: (props: SetupStepProps) => <StubStep id="questions" {...props} /> }))
vi.mock('./steps/profile-step', () => ({
  ProfileStep: (props: SetupStepProps & { onComplete: () => Promise<boolean> }) => (
    <StubStep id="profile" {...props}>
      <StepFooter
        primary={
          <button type="button" onClick={() => void props.onComplete()}>
            stub complete
          </button>
        }
        aside={<button type="button">stub aside</button>}
        progress={{ done: 1, total: 6, label: '1 of 6 done' }}
      />
    </StubStep>
  ),
}))

function StubStep({ id, children, ...props }: SetupStepProps & { id: SetupStepId; children?: React.ReactNode }) {
  return (
    <section
      data-testid={`setup-step-${id}`}
      data-can-decide={String(props.canDecide)}
      data-can-upload={String(props.canUpload)}
      data-busy={String(props.busy)}
    >
      {props.onNext && (
        <button type="button" onClick={props.onNext}>
          stub next
        </button>
      )}
      <button type="button" onClick={() => props.onGoTo('questions')}>
        stub to questions
      </button>
      {children}
    </section>
  )
}

const onDecide = vi.fn()
const onFiles = vi.fn()
const onReread = vi.fn()
const onComplete = vi.fn()
const onRetry = vi.fn()

function setup(view: IntakeView, props: Partial<IntakeSetupViewProps> = {}) {
  return render(
    <IntakeSetupView
      view={view}
      projectId={view.projectId}
      projectName="Wohnanlage Gartenstraße 12"
      busy={false}
      stale={false}
      canUpload
      uploading={false}
      onFiles={onFiles}
      onDecide={onDecide}
      onChangeBuilding={vi.fn()}
      onReread={onReread}
      onComplete={onComplete}
      onRetry={onRetry}
      {...props}
    />
  )
}

function at(search: string): void {
  window.history.replaceState(null, '', `/app/projects/p1/setup${search}`)
}

/** A past project keeps the five steps to its end. */
const PAST_READY: IntakeView = { ...INTAKE_READY, mode: 'closing' }
const PAST_READING: IntakeView = { ...INTAKE_READING, mode: 'closing' }
const PAST_COMPLETED: IntakeView = { ...INTAKE_COMPLETED, mode: 'closing' }

const shown = (): string | null => screen.getByTestId('intake-setup').getAttribute('data-step')
const rail = () => screen.getByRole('navigation', { name: 'Steps of the setup' })
const stepButton = (name: RegExp) => within(rail()).getByRole('button', { name })

describe('IntakeSetupView', () => {
  let pushState: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.clearAllMocks()
    onDecide.mockResolvedValue(true)
    onComplete.mockResolvedValue(true)
    at('')
    const push = window.history.pushState.bind(window.history)
    pushState = vi.spyOn(window.history, 'pushState').mockImplementation((...args) => {
      push(...args)
      address.notify()
    })
  })

  afterEach(() => {
    pushState.mockRestore()
  })

  describe('which step it opens on', () => {
    it.each<[string, IntakeView, SetupStepId]>([
      ['no documents yet', INTAKE_WAITING, 'filing'],
      ['a reading that has found something, of a past project', PAST_READING, 'profile'],
      ['a reading that has found something', INTAKE_READING, 'profile'],
      ['decisive questions open', INTAKE_READY, 'questions'],
      ['decisive questions open, of a past project', PAST_READY, 'questions'],
      ['nothing left to ask', INTAKE_CLOSING, 'profile'],
      ['a finished setup', INTAKE_COMPLETED, 'profile'],
    ])('%s', (_, view, step) => {
      expect(defaultSetupStep(view)).toBe(step)
      setup(view)
      expect(shown()).toBe(step)
      expect(screen.getByTestId(`setup-step-${step}`)).toBeInTheDocument()
    })

    it('opens on the reading while it has found nothing yet, and while a reading that found nothing failed', () => {
      const nothing = { counts: { ...INTAKE_READING.counts, suggested: 0 }, groups: [] }
      expect(defaultSetupStep({ ...INTAKE_READING, ...nothing })).toBe('reading')
      expect(defaultSetupStep({ ...INTAKE_FAILED, ...nothing })).toBe('reading')
      expect(defaultSetupStep({ ...INTAKE_WAITING, counts: { ...INTAKE_WAITING.counts, unreadDocuments: 4 }, groups: [] })).toBe(
        'reading'
      )
    })

    it('opens on the Rückfragen when only a location document is missing, without counting it as open', () => {
      const view: IntakeView = { ...QUESTIONS_READY, mode: 'closing', contradictions: [], questions: [] }
      expect(defaultSetupStep(view)).toBe('questions')
      expect(defaultSetupStep({ ...view, locationRegister: undefined })).toBe('profile')
      expect(questionRound(view).openIds).toEqual([])
    })

    it('stays on its step while the reading changes the view underneath', () => {
      const { rerender } = setup(INTAKE_WAITING)
      expect(shown()).toBe('filing')
      rerender(
        <IntakeSetupView
          view={PAST_READY}
          projectId={PAST_READY.projectId}
          busy={false}
          stale={false}
          canUpload
          uploading={false}
          onFiles={onFiles}
          onDecide={onDecide}
          onChangeBuilding={vi.fn()}
          onReread={onReread}
          onComplete={onComplete}
          onRetry={onRetry}
        />
      )
      expect(shown()).toBe('filing')
    })
  })

  describe('the step in the address', () => {
    it('opens the step the address names, whatever the default', () => {
      at('?setup=project')
      setup(PAST_READY)
      expect(shown()).toBe('project')
    })

    it('resumes on the step the project was left on when the address names none', () => {
      at('?setup=resume')
      setup({ ...PAST_READY, setupStep: 'filing' })
      expect(shown()).toBe('filing')
    })

    it('reports each step it shows, so the sheet can keep it, and closes through the caller', async () => {
      const onStepShown = vi.fn()
      const onLeave = vi.fn()
      setup(PAST_READY, { onStepShown, onLeave })
      expect(onStepShown).toHaveBeenLastCalledWith('questions')

      await userEvent.click(stepButton(/^5\. Profile/))
      expect(onStepShown).toHaveBeenLastCalledWith('profile')

      await userEvent.click(screen.getAllByRole('button', { name: /^Close the setup/ })[0])
      expect(onLeave).toHaveBeenCalledTimes(1)
    })

    it('ignores a step it does not know', () => {
      at('?setup=documents')
      setup(PAST_READY)
      expect(shown()).toBe('questions')
    })

    it('writes the chosen step into the address, keeps the rest, and drops the create dialog’s handover', async () => {
      at('?drop=new-project:abc&from=inbox')
      setup(PAST_READY)

      await userEvent.click(stepButton(/^2\. Filing/))

      expect(shown()).toBe('filing')
      const params = new URLSearchParams(window.location.search)
      expect(params.get('setup')).toBe('filing')
      expect(params.get('from')).toBe('inbox')
      expect(params.get('drop')).toBeNull()
      expect(pushState).toHaveBeenCalledTimes(1)
    })

    it('follows back and forward', async () => {
      setup(PAST_READY)
      await userEvent.click(stepButton(/^5\. Profile/))
      expect(shown()).toBe('profile')

      act(() => {
        window.history.replaceState(null, '', '/app/projects/p1/setup')
        address.notify()
      })
      expect(shown()).toBe('questions')
    })
  })

  describe('the stepper', () => {
    it('names the five steps, all of them reachable, with a note on each that has one', () => {
      setup(PAST_READY)
      const names = within(rail())
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
      expect(names).toEqual([
        '1. Project',
        '2. Filing — 23 files',
        '3. Evaluation — 23 evaluated',
        '4. Questions — 4 open',
        '5. Profile — 41 values',
      ])
      for (const button of within(rail()).getAllByRole('button')) expect(button).toBeEnabled()
      expect(stepButton(/^4\./)).toHaveAttribute('aria-current', 'step')
    })

    it('says how far the reading is while it runs, and that a failed one was interrupted', () => {
      const { unmount } = setup(PAST_READING)
      expect(stepButton(/^3\. Evaluation/)).toHaveAccessibleName('3. Evaluation — 9 of 23 evaluated')
      unmount()
      setup(INTAKE_FAILED)
      expect(stepButton(/^3\. Evaluation/)).toHaveAccessibleName('3. Evaluation — interrupted')
    })

    it('gives each step its way on, and none on the last', async () => {
      at('?setup=project')
      setup(PAST_READY)
      for (const step of ['filing', 'reading', 'questions', 'profile']) {
        await userEvent.click(screen.getByRole('button', { name: 'stub next' }))
        expect(shown()).toBe(step)
      }
      expect(screen.queryByRole('button', { name: 'stub next' })).toBeNull()
    })

    it('lets a step send the person to another', async () => {
      at('?setup=profile')
      setup(PAST_READY)
      await userEvent.click(screen.getByRole('button', { name: 'stub to questions' }))
      expect(shown()).toBe('questions')
      expect(new URLSearchParams(window.location.search).get('setup')).toBe('questions')
    })
  })

  describe('what the frame hands a step', () => {
    it('lets a person who may decide decide, and takes uploads', () => {
      setup(PAST_READY, { busy: true })
      const step = screen.getByTestId('setup-step-questions')
      expect(step).toHaveAttribute('data-can-decide', 'true')
      expect(step).toHaveAttribute('data-can-upload', 'true')
      expect(step).toHaveAttribute('data-busy', 'true')
    })

    it('decides nothing and takes nothing on a finished setup', () => {
      setup(PAST_COMPLETED)
      const step = screen.getByTestId('setup-step-profile')
      expect(step).toHaveAttribute('data-can-decide', 'false')
      expect(step).toHaveAttribute('data-can-upload', 'false')
    })
  })

  describe('the bar and the footer', () => {
    it('offers the next step in the footer when a step names no action of its own', async () => {
      setup(PAST_READY)
      const footer = screen.getByTestId('intake-setup-footer')
      await userEvent.click(within(footer).getByRole('button', { name: 'On to Profile' }))
      expect(shown()).toBe('profile')
    })
  })

  describe('notices above the step', () => {
    it('says the reading failed, on every step, and offers another', async () => {
      for (const step of ['project', 'profile']) {
        at(`?setup=${step}`)
        const { unmount } = setup(INTAKE_FAILED)
        const alert = screen.getByTestId('intake-failed')
        expect(alert).toHaveTextContent(`${PRODUCT_NAME} could not finish reading`)
        await userEvent.click(within(alert).getByRole('button', { name: 'Start reading again' }))
        unmount()
      }
      expect(onReread).toHaveBeenCalledTimes(2)
    })

    it('offers no retry in the failed alert to a reader who may not decide', () => {
      setup({ ...INTAKE_FAILED, canDecide: false })
      expect(within(screen.getByTestId('intake-failed')).queryByRole('button')).toBeNull()
    })

    it('offers to retry when the last refresh failed', async () => {
      setup(PAST_READY, { stale: true })
      expect(screen.getByText('We could not load the setup.')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
      expect(onRetry).toHaveBeenCalledTimes(1)
    })

    it('says why a reader who may not decide cannot', () => {
      setup({ ...PAST_READY, canDecide: false })
      expect(screen.getByText('You can look at the setup, not change it.')).toBeInTheDocument()
      expect(screen.getByTestId('setup-step-questions')).toHaveAttribute('data-can-decide', 'false')
    })

    it('says a finished setup is finished, with the way to the project', () => {
      setup(PAST_COMPLETED)
      const note = screen.getByTestId('intake-completed')
      expect(note).toHaveTextContent('The setup is finished and the project is closed.')
      expect(within(note).getByRole('link', { name: 'To the project' })).toHaveAttribute(
        'href',
        `/app/projects/${PAST_COMPLETED.projectId}/chat`
      )
    })

    it('a finished setup still says what is open, and takes the answers', async () => {
      const finished: IntakeView = { ...PAST_READY, status: 'completed' }
      const open = questionRound(finished).openIds.length
      expect(open).toBeGreaterThan(0)
      at('?setup=profile')
      setup(finished)
      expect(stepButton(/^4\. Questions/)).toHaveAccessibleName(`4. Questions — ${open} open`)
      expect(screen.getByTestId('intake-completed')).toHaveTextContent('You can still answer.')
      expect(screen.getByTestId('setup-step-profile')).toHaveAttribute('data-can-decide', 'false')
      await userEvent.click(screen.getByRole('button', { name: 'Answer the questions' }))
      expect(screen.getByTestId('setup-step-questions')).toHaveAttribute('data-can-decide', 'true')
    })
  })

  describe('the end of the setup', () => {
    const finish = async (onAsk = vi.fn(), onLeave = vi.fn()) => {
      at('?setup=profile')
      const props = { onAsk, onLeave }
      const { rerender } = setup(INTAKE_READY, props)
      await userEvent.click(screen.getByRole('button', { name: 'stub complete' }))
      rerender(
        <IntakeSetupView
          view={{ ...INTAKE_READY, status: 'completed', start: undefined }}
          projectId={INTAKE_READY.projectId}
          busy={false}
          stale={false}
          canUpload
          uploading={false}
          onFiles={onFiles}
          onDecide={onDecide}
          onChangeBuilding={vi.fn()}
          onReread={onReread}
          onComplete={onComplete}
          onRetry={onRetry}
          {...props}
        />
      )
      return props
    }

    it('says it is finished and takes the first question, with every step done', async () => {
      const { onAsk } = await finish()
      expect(screen.getByRole('heading', { name: 'The setup is finished.' })).toBeInTheDocument()
      expect(rail().querySelector('[aria-current]')).toBeNull()
      expect(screen.queryByTestId('intake-setup-footer')).toBeNull()
      await userEvent.type(screen.getByRole('textbox', { name: 'Your question about the project' }), 'Was fehlt?{Enter}')
      expect(onAsk).toHaveBeenCalledWith('Was fehlt?')
    })

    it('leads to the project, or back to what is still open in the profile', async () => {
      const { onLeave } = await finish()
      await userEvent.click(screen.getByRole('button', { name: 'To the project' }))
      expect(onLeave).toHaveBeenCalledTimes(1)
      await userEvent.click(screen.getByRole('button', { name: 'Answer now' }))
      expect(screen.getByTestId('setup-step-profile')).toHaveAttribute('data-can-decide', 'true')
    })

    it('stays on the profile when finishing failed', async () => {
      onComplete.mockResolvedValue(false)
      at('?setup=profile')
      setup(INTAKE_READY)
      await userEvent.click(screen.getByRole('button', { name: 'stub complete' }))
      expect(screen.queryByTestId('setup-done')).toBeNull()
    })

    it('opens a setup finished earlier on the profile, open to changes', () => {
      setup({ ...INTAKE_READY, status: 'completed' })
      expect(screen.getByTestId('setup-step-profile')).toHaveAttribute('data-can-decide', 'true')
      expect(screen.queryByTestId('setup-done')).toBeNull()
      expect(screen.queryByTestId('intake-completed')).toBeNull()
    })
  })

  describe('drops', () => {
    const dataTransfer = (file: File) => ({ dataTransfer: { types: ['Files'], files: [file], items: [] } })

    it.each(['project', 'reading', 'questions', 'profile'])('files a document dropped anywhere on the %s step', async (step) => {
      at(`?setup=${step}`)
      setup(PAST_READY)
      const file = new File(['%PDF'], 'EG.pdf', { type: 'application/pdf' })

      fireEvent.drop(screen.getByTestId('intake-setup'), dataTransfer(file))

      await vi.waitFor(() => expect(onFiles).toHaveBeenCalledWith([file], { truncated: false, unreadable: 0 }))
    })

    it('leaves a drop on the Ablage to its tree, which chooses before anything is uploaded', () => {
      at('?setup=filing')
      setup(PAST_READY)
      fireEvent.drop(screen.getByTestId('intake-setup'), dataTransfer(new File(['%PDF'], 'EG.pdf', { type: 'application/pdf' })))
      expect(onFiles).not.toHaveBeenCalled()
    })

    it('chooses from a folder in the Ablage first, wherever it was dropped', async () => {
      at('?setup=reading')
      setup(PAST_READY)
      const plan = new File(['%PDF'], 'EG.pdf', { type: 'application/pdf' })
      Object.defineProperty(plan, 'webkitRelativePath', { value: 'Projekt/EG.pdf' })
      fireEvent.drop(screen.getByTestId('intake-setup'), dataTransfer(plan))
      await vi.waitFor(() => expect(shown()).toBe('filing'))
      expect(screen.getByTestId('setup-step-filing')).toHaveTextContent('folder of 1')
      expect(onFiles).not.toHaveBeenCalled()
    })

    it('opens the Ablage with the folder dropped while the project was created', async () => {
      at('?setup=project')
      setup(PAST_READY, { droppedFolder: [new File(['%PDF'], 'EG.pdf')] })
      await vi.waitFor(() => expect(shown()).toBe('filing'))
      expect(screen.getByTestId('setup-step-filing')).toHaveTextContent('folder of 1')
    })

    it('takes no drop on a finished setup', () => {
      setup(PAST_COMPLETED)
      fireEvent.drop(screen.getByTestId('intake-setup'), dataTransfer(new File(['%PDF'], 'EG.pdf', { type: 'application/pdf' })))
      expect(onFiles).not.toHaveBeenCalled()
    })
  })
})
