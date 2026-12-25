import { act, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { INTAKE_COMPLETED, INTAKE_READING, INTAKE_READY } from '@/app/dev/_fixtures/project-intake'
import { ProjectIntakeRequestError, type ProjectIntakeClient } from '@/lib/project-intake/client'
import type { IntakeView } from '@/lib/project-intake/types'
import { useChatStore } from '@/features/chat/store'
import { useSetupProgressStore } from '@/components/shell/setup-progress'
import type { IntakeSetupSessionProps } from './intake-setup'
import { ProjectSetupSheet } from './setup-sheet'

const address = vi.hoisted(() => ({ search: '', pathname: '/app/projects/p1/files', replace: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: address.replace, push: vi.fn() }),
  usePathname: () => address.pathname,
  useSearchParams: () => new URLSearchParams(address.search),
}))
vi.mock('./intake-setup', () => ({
  NoIntakeSetup: () => <p>no intake</p>,
  IntakeSetupSession: ({ onStepShown, onLeave, onAsk }: IntakeSetupSessionProps) => (
    <section data-testid="setup-session">
      <button type="button" onClick={() => onStepShown?.('profile')}>
        show profile
      </button>
      <button type="button" onClick={onLeave}>
        leave
      </button>
      <button type="button" onClick={() => onAsk?.('Was fehlt?')}>
        ask
      </button>
    </section>
  ),
}))

const client = {
  get: vi.fn<ProjectIntakeClient['get']>(),
  start: vi.fn<ProjectIntakeClient['start']>(),
  decide: vi.fn<ProjectIntakeClient['decide']>(),
  changeBuilding: vi.fn<ProjectIntakeClient['changeBuilding']>(),
  complete: vi.fn<ProjectIntakeClient['complete']>(),
  saveStep: vi.fn<ProjectIntakeClient['saveStep']>(),
}

const sheet = (setupOpen = true) => (
  <ProjectSetupSheet
      projectId="p1"
      projectName="Haus am See"
      collectionName="proj_1"
      projectClosed={false}
      setupOpen={setupOpen}
      client={client}
    />
)

function mount(setupOpen = true) {
  return render(sheet(setupOpen))
}

beforeEach(() => {
  vi.clearAllMocks()
  client.complete.mockResolvedValue({ ...INTAKE_READY, status: 'completed' })
  address.search = ''
  address.pathname = '/app/projects/p1/files'
  useSetupProgressStore.setState({ published: {} })
  client.get.mockResolvedValue(INTAKE_READY)
  client.saveStep.mockImplementation(async (_project, step) => step)
})

describe('ProjectSetupSheet', () => {
  it('stays closed without `?setup`, and publishes where an open setup stands for the sidebar and the chat', async () => {
    mount()
    await waitFor(() => expect(useSetupProgressStore.getState().published.p1).toMatchObject({ step: 'reading', start: 'read' }))
    expect(screen.queryByTestId('setup-session')).toBeNull()
  })

  it('resumes on the step the project was left on', async () => {
    client.get.mockResolvedValue({ ...INTAKE_READY, mode: 'closing', setupStep: 'filing' } satisfies IntakeView)
    mount()
    await waitFor(() => expect(useSetupProgressStore.getState().published.p1?.step).toBe('filing'))
  })

  it('opens over the page on `?setup`, keeps each step it shows, and closes back to the page', async () => {
    address.search = 'setup=questions&folder=f1'
    mount()
    await screen.findByTestId('setup-session')

    await userEvent.click(screen.getByRole('button', { name: 'show profile' }))
    expect(client.saveStep).toHaveBeenCalledWith('p1', 'profile')
    expect(useSetupProgressStore.getState().published.p1?.step).toBe('profile')

    await userEvent.click(screen.getByRole('button', { name: 'leave' }))
    expect(address.replace).toHaveBeenCalledWith('/app/projects/p1/files?folder=f1', { scroll: false })
  })

  it('is over once the person leaves it with the files read, and confirms nothing by that', async () => {
    address.search = 'setup=reading'
    mount()
    await userEvent.click(await screen.findByRole('button', { name: 'leave' }))
    expect(client.complete).toHaveBeenCalledTimes(1)
    expect(client.decide).not.toHaveBeenCalled()
    await waitFor(() => expect(useSetupProgressStore.getState().published.p1).toBeNull())
  })

  it.each<[string, IntakeView]>([
    ['files are still being read, which finishing would stop', INTAKE_READING],
    ['a past project waits to be closed', { ...INTAKE_READY, mode: 'closing' }],
    ['the reader may not finish it', { ...INTAKE_READY, canComplete: false }],
  ])('stays open when it is left while %s', async (_, view) => {
    client.get.mockResolvedValue(view)
    address.search = 'setup=reading'
    mount()
    await userEvent.click(await screen.findByRole('button', { name: 'leave' }))
    expect(address.replace).toHaveBeenCalledWith('/app/projects/p1/files', { scroll: false })
    expect(client.complete).not.toHaveBeenCalled()
  })

  it('hands the question to the chat even when the setup could not be finished', async () => {
    client.complete.mockRejectedValue(new ProjectIntakeRequestError(500, 'INTERNAL', 'down'))
    address.search = 'setup=reading'
    address.pathname = '/app/projects/p1/chat'
    const { rerender } = mount()
    await userEvent.click(await screen.findByRole('button', { name: 'ask' }))
    address.search = ''
    rerender(sheet())
    await waitFor(() => expect(useChatStore.getState().composerPrefill).toEqual({ text: 'Was fehlt?', send: true }))
    expect(client.complete).toHaveBeenCalledTimes(1)
  })

  it('writes the kept step into an address that only asks to resume', async () => {
    client.get.mockResolvedValue({ ...INTAKE_READY, setupStep: 'reading' })
    address.search = 'setup=resume'
    mount()
    await screen.findByTestId('setup-session')
    expect(address.replace).toHaveBeenCalledWith('/app/projects/p1/files?setup=reading', { scroll: false })
  })

  it('keeps no step for a reader who may not decide', async () => {
    client.get.mockResolvedValue({ ...INTAKE_READY, canDecide: false })
    address.search = 'setup=questions'
    mount()
    await screen.findByTestId('setup-session')
    await userEvent.click(screen.getByRole('button', { name: 'show profile' }))
    expect(client.saveStep).not.toHaveBeenCalled()
  })

  it('offers no entry for a finished setup, and loads nothing when none is open or asked for', async () => {
    client.get.mockResolvedValue(INTAKE_COMPLETED)
    const { unmount } = mount()
    await waitFor(() => expect(client.get).toHaveBeenCalled())
    await act(async () => undefined)
    expect(useSetupProgressStore.getState().published.p1).toBeNull()
    unmount()

    client.get.mockClear()
    mount(false)
    await act(async () => undefined)
    expect(client.get).not.toHaveBeenCalled()
    expect(useSetupProgressStore.getState().published.p1).toBeNull()
  })

  it('offers another try after a failed load, and shows the setup once it loads', async () => {
    client.get.mockRejectedValueOnce(new ProjectIntakeRequestError(500, 'INTERNAL', 'down'))
    address.search = 'setup=questions'
    mount()
    await userEvent.click(await screen.findByRole('button', { name: /try again|retry/i }))
    expect(await screen.findByTestId('setup-session')).toBeInTheDocument()
    expect(client.get).toHaveBeenCalledTimes(2)
  })

  it('loads again when the sheet is opened after a failed load, without a reload of the page', async () => {
    client.get.mockRejectedValueOnce(new ProjectIntakeRequestError(500, 'INTERNAL', 'down'))
    const { rerender } = mount()
    await waitFor(() => expect(client.get).toHaveBeenCalledTimes(1))
    await act(async () => undefined)
    expect(useSetupProgressStore.getState().published.p1).toBeUndefined()

    address.search = 'setup=resume'
    rerender(sheet())
    expect(await screen.findByTestId('setup-session')).toBeInTheDocument()
    expect(client.get).toHaveBeenCalledTimes(2)
  })

  it('finds an intake started after it first found none, the next time the sheet opens', async () => {
    client.get.mockRejectedValueOnce(new ProjectIntakeRequestError(404, 'NOT_FOUND', 'none'))
    address.search = 'setup=resume'
    const { rerender } = mount()
    expect(await screen.findByText('no intake')).toBeInTheDocument()

    address.search = ''
    rerender(sheet())
    address.search = 'setup=resume'
    rerender(sheet())
    expect(await screen.findByTestId('setup-session')).toBeInTheDocument()
    expect(client.get).toHaveBeenCalledTimes(2)
  })
})
