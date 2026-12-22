import { act, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INTAKE_READY } from '@/app/dev/_fixtures/project-intake'
import type { ProjectIntakeClient } from '@/lib/project-intake/client'
import { useSetupProgressStore } from '@/components/shell/setup-progress'
import type { IntakeSetupSessionProps } from './intake-setup'
import { ProjectSetupSheet } from './setup-sheet'
import type { SetupStepId, SetupStepProps } from './steps/types'

const address = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    listeners,
    notify: () => {
      for (const listener of listeners) listener()
    },
  }
})

function at(search: string): void {
  window.history.replaceState(null, '', `/app/projects/p1/chat${search}`)
  address.notify()
}

vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useRouter: () => ({
      push: vi.fn(),
      replace: (href: string) => {
        window.history.replaceState(null, '', href)
        address.notify()
      },
    }),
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

vi.mock('../hooks/use-intake-upload', () => ({ useIntakeUpload: () => ({ shelfUpload: { underway: false } }) }))
vi.mock('./intake-upload-dialogs', () => ({ IntakeUploadDialogs: () => null }))
vi.mock('./intake-setup', async () => {
  const { IntakeSetupView } = await import('./intake-setup-view')
  return {
    NoIntakeSetup: () => <p>no intake</p>,
    IntakeSetupSession: ({ intake, uploads: _uploads, collectionName: _collection, projectClosed: _closed, ...rest }: IntakeSetupSessionProps) => (
      <IntakeSetupView
        view={intake.view}
        busy={false}
        stale={false}
        canUpload
        uploading={false}
        onFiles={vi.fn()}
        onDecide={vi.fn()}
        onChangeBuilding={vi.fn()}
        onReread={vi.fn()}
        onComplete={vi.fn()}
        onRetry={vi.fn()}
        {...rest}
      />
    ),
  }
})

function StubStep({ id }: SetupStepProps & { id: SetupStepId }) {
  return <section data-testid={`setup-step-${id}`} />
}
vi.mock('./steps/project-step', () => ({ ProjectStep: (props: SetupStepProps) => <StubStep id="project" {...props} /> }))
vi.mock('./steps/filing-step', () => ({ FilingStep: (props: SetupStepProps) => <StubStep id="filing" {...props} /> }))
vi.mock('./steps/reading-step', () => ({ ReadingStep: (props: SetupStepProps) => <StubStep id="reading" {...props} /> }))
vi.mock('./steps/questions-step', () => ({ QuestionsStep: (props: SetupStepProps) => <StubStep id="questions" {...props} /> }))
vi.mock('./steps/profile-step', () => ({ ProfileStep: (props: SetupStepProps) => <StubStep id="profile" {...props} /> }))

const client = {
  get: vi.fn<ProjectIntakeClient['get']>(),
  start: vi.fn<ProjectIntakeClient['start']>(),
  decide: vi.fn<ProjectIntakeClient['decide']>(),
  changeBuilding: vi.fn<ProjectIntakeClient['changeBuilding']>(),
  complete: vi.fn<ProjectIntakeClient['complete']>(),
  saveStep: vi.fn<ProjectIntakeClient['saveStep']>(),
}

const sheet = () => (
  <ProjectSetupSheet
    projectId="p1"
    projectName="Haus am See"
    collectionName="proj_1"
    projectClosed={false}
    setupOpen
    client={client}
  />
)

const kept = () => useSetupProgressStore.getState().published.p1?.step
const rail = () => screen.getByRole('navigation', { name: 'Steps of the setup' })

let pushState: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks()
  at('')
  const push = window.history.pushState.bind(window.history)
  pushState = vi.spyOn(window.history, 'pushState').mockImplementation((...args) => {
    push(...args)
    address.notify()
  })
  useSetupProgressStore.setState({ published: {} })
  client.get.mockResolvedValue({ ...INTAKE_READY, setupStep: 'questions' })
  client.saveStep.mockImplementation(async (_project, step) => step)
})

afterEach(() => {
  pushState.mockRestore()
})

describe('the setup sheet and the step it keeps', () => {
  it('keeps the step the person was last on when they close the sheet, and reopens on it', async () => {
    at('?setup=questions')
    render(sheet())
    await screen.findByTestId('setup-step-questions')

    await userEvent.click(within(rail()).getByRole('button', { name: /^2\. Filing/ }))
    expect(await screen.findByTestId('setup-step-filing')).toBeInTheDocument()
    expect(client.saveStep.mock.calls).toEqual([['p1', 'filing']])

    await userEvent.click(screen.getAllByRole('button', { name: /^Close the setup/ })[0])
    await waitFor(() => expect(new URLSearchParams(window.location.search).has('setup')).toBe(false))
    await act(async () => undefined)

    expect(client.saveStep.mock.calls).toEqual([['p1', 'filing']])
    expect(kept()).toBe('filing')

    act(() => at('?setup=resume'))
    await waitFor(() => expect(new URLSearchParams(window.location.search).get('setup')).toBe('filing'))
    expect(await screen.findByTestId('setup-step-filing')).toBeInTheDocument()
    expect(client.saveStep.mock.calls).toEqual([['p1', 'filing']])
  })
})
