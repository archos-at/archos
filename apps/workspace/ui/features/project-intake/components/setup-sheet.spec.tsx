import { act, fireEvent, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { INTAKE_COMPLETED, INTAKE_READING, INTAKE_READY, INTAKE_WAITING } from '@/app/dev/_fixtures/project-intake'
import { ProjectIntakeRequestError, type ProjectIntakeClient } from '@/lib/project-intake/client'
import type { IntakeView } from '@/lib/project-intake/types'
import { useSetupProgressStore } from '@/components/shell/setup-progress'
import { useDocumentsStore } from '@/features/documents/store'
import { UploadOrchestrator } from '@/features/documents/orchestrator'
import type { TrackedFile } from '@/features/documents/types'
import type { IntakeSetupSessionProps } from './intake-setup'
import { INTAKE_POLL_MS } from '../hooks/use-intake'
import { ProjectSetupSheet } from './setup-sheet'

const address = vi.hoisted(() => ({ search: '', replace: vi.fn(), push: vi.fn() }))
const uploads = vi.hoisted(() => ({ underway: false }))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: address.replace, push: address.push }),
  usePathname: () => '/app/projects/p1/files',
  useSearchParams: () => new URLSearchParams(address.search),
}))
vi.mock('../hooks/use-intake-upload', () => ({ useIntakeUpload: () => ({ shelfUpload: uploads }) }))
vi.mock('./intake-upload-dialogs', () => ({ IntakeUploadDialogs: () => <p data-testid="upload-questions" /> }))
vi.mock('./intake-setup', () => ({
  NoIntakeSetup: () => <p>no intake</p>,
  IntakeSetupSession: ({ onStepShown, onLeave }: IntakeSetupSessionProps) => (
    <section data-testid="setup-session">
      <button type="button" onClick={() => onStepShown?.('profile')}>
        show profile
      </button>
      <button type="button" onClick={onLeave}>
        leave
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
  address.search = ''
  uploads.underway = false
  useDocumentsStore.setState({ trackedFiles: [] })
  useSetupProgressStore.setState({ published: {} })
  client.get.mockResolvedValue(INTAKE_READY)
  client.saveStep.mockImplementation(async (_project, step) => step)
})

describe('ProjectSetupSheet', () => {
  it('stays closed without `?setup`, and publishes where an open setup stands for the sidebar and the chat', async () => {
    mount()
    await waitFor(() => expect(useSetupProgressStore.getState().published.p1?.step).toBe('questions'))
    expect(screen.queryByTestId('setup-session')).toBeNull()
  })

  it('resumes on the step the project was left on', async () => {
    client.get.mockResolvedValue({ ...INTAKE_READY, setupStep: 'filing' } satisfies IntakeView)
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

  it('writes the kept step into an address that only asks to resume', async () => {
    client.get.mockResolvedValue({ ...INTAKE_READY, setupStep: 'filing' })
    address.search = 'setup=resume'
    mount()
    await screen.findByTestId('setup-session')
    expect(address.replace).toHaveBeenCalledWith('/app/projects/p1/files?setup=filing', { scroll: false })
  })

  it('leads past a reading that finished while the setup was closed', async () => {
    client.get.mockResolvedValue({ ...INTAKE_READY, setupStep: 'reading' })
    address.search = 'setup=resume'
    mount()
    await screen.findByTestId('setup-session')
    expect(address.replace).toHaveBeenCalledWith('/app/projects/p1/files?setup=questions', { scroll: false })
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

describe('a reading that ends in the background', () => {
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => void vi.useRealTimers())

  const readUntil = async (ended: IntakeView) => {
    client.get.mockResolvedValueOnce({ ...INTAKE_READING, setupStep: 'reading' }).mockResolvedValue({ ...ended, setupStep: 'reading' })
    mount()
    await waitFor(() => expect(useSetupProgressStore.getState().published.p1?.activity).toBe('analyzing'))
    await act(async () => void (await vi.advanceTimersByTimeAsync(INTAKE_POLL_MS)))
  }

  it('says so once, and leaves the way to the open questions in the sidebar', async () => {
    await readUntil(INTAKE_READY)
    expect(useSetupProgressStore.getState().published.p1).toMatchObject({ activity: 'ready', step: 'questions' })
    expect(toast.success).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith(
      'The documents of Haus am See are analyzed',
      expect.objectContaining({ duration: 15_000, unstyled: true })
    )
    render(<>{vi.mocked(toast.success).mock.calls[0][1]?.description}</>)
    expect(screen.getByText('4 questions are still open.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(toast.dismiss).toHaveBeenCalledTimes(1)
    expect(address.push).toHaveBeenCalledWith(expect.stringContaining('setup=questions'), { scroll: false })
  })

  it('asks at once what became of the files, which a closed setup hears nothing about', async () => {
    const askNow = vi.spyOn(UploadOrchestrator, 'askNow')
    await readUntil(INTAKE_READY)
    expect(askNow).toHaveBeenCalledTimes(1)
    askNow.mockRestore()
  })

  it('says that it was interrupted', async () => {
    await readUntil({ ...INTAKE_READING, status: 'failed' })
    expect(toast.warning).toHaveBeenCalledTimes(1)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('stays quiet while the setup is open and shows it itself', async () => {
    address.search = 'setup=reading'
    await readUntil(INTAKE_READY)
    expect(toast.success).not.toHaveBeenCalled()
  })
})

describe('uploads of a setup that was closed', () => {
  const file = (status: TrackedFile['status']): TrackedFile => ({
    id: 'up-1', fileName: 'Lageplan.pdf', fileSize: 1000, status, progress: 0, collectionName: 'proj_1', uploadedAt: '2026-12-22T10:00:00.000Z',
  }) as TrackedFile
  const track = (status: TrackedFile['status']) => act(() => useDocumentsStore.setState({ trackedFiles: [file(status)] }))

  it('still asks what they need answered, and lets go once they are through', async () => {
    address.search = 'setup=filing'
    uploads.underway = true
    const { rerender } = mount()
    await screen.findByTestId('setup-session')
    expect(screen.queryByTestId('upload-questions')).toBeNull()

    address.search = ''
    rerender(sheet())
    await waitFor(() => expect(screen.queryByTestId('setup-session')).toBeNull())
    expect(screen.getByTestId('upload-questions')).toBeInTheDocument()

    uploads.underway = false
    rerender(sheet())
    await waitFor(() => expect(screen.queryByTestId('upload-questions')).toBeNull())
  })

  it('stand in the sidebar, and say when a file did not make it', async () => {
    client.get.mockResolvedValue(INTAKE_WAITING)
    mount()
    await waitFor(() => expect(useSetupProgressStore.getState().published.p1).toBeTruthy())
    track('uploading')
    expect(useSetupProgressStore.getState().published.p1?.activity).toBe('uploading')
    track('failed')
    expect(useSetupProgressStore.getState().published.p1?.activity).toBeNull()
    expect(toast.warning).toHaveBeenCalledWith('1 file was not uploaded', expect.anything())
  })
})
