import { render, screen, waitFor, within } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INTAKE_WAITING } from '@/app/dev/_fixtures/project-intake'
import { IntakeSetup } from './intake-setup'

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
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

const send = vi.fn()
const uploadHook = vi.hoisted(() => vi.fn())
vi.mock('../hooks/use-intake-upload', () => ({ useIntakeUpload: uploadHook }))

const decision = {
  open: false,
  setOpen: vi.fn(),
  plan: null,
  pending: false,
  kind: 'folder',
}

describe('IntakeSetup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    uploadHook.mockReturnValue({
      send,
      shelfUpload: {
        decision,
        applyFolderPlan: vi.fn(),
        onReleaseChange: vi.fn(),
        onRevisionChange: vi.fn(),
        onConflictChange: vi.fn(),
        conflictPrompt: { ask: vi.fn(), question: null, resolve: vi.fn() },
      },
      upload: {
        trackedFiles: [],
        isUploading: false,
        retryFile: vi.fn(),
        cancelFile: vi.fn(),
        cancelUpload: vi.fn(),
        dismissFiles: vi.fn(),
      },
    })
  })

  describe('while documents go up (#1100)', () => {
    const uploads = (extra: Record<string, unknown>, open = false) => {
      const hook = uploadHook()
      uploadHook.mockReturnValue({
        ...hook,
        shelfUpload: { ...hook.shelfUpload, decision: { ...decision, open } },
        upload: { ...hook.upload, ...extra },
      })
    }
    const sent = {
      id: 'up-1',
      fileName: 'Lageplan.pdf',
      fileSize: 1000,
      status: 'uploading',
      uploadStartedAt: 1,
      progress: 40,
      bytesUploaded: 400,
      collectionName: 'proj_1',
    }

    afterEach(() => window.history.replaceState(null, '', '/'))

    it.each(['project', 'filing', 'reading', 'questions', 'profile'])(
      'says on the %s step how many files have arrived, and lists them on the filing step',
      (step) => {
        window.history.replaceState(null, '', `/app/projects/p1/setup?setup=${step}`)
        uploads({ trackedFiles: [sent], isUploading: true })
        render(<IntakeSetup projectId="p1" collectionName="proj_1" initial={INTAKE_WAITING} projectClosed={false} />)
        expect(screen.getByTestId('intake-setup')).toHaveAttribute('data-step', step)
        expect(screen.getByTestId('intake-setup-rail')).toHaveTextContent('0 of 1 arrived')
        if (step === 'filing') expect(within(screen.getByTestId('filing-upload-list')).getByText('Lageplan.pdf')).toBeInTheDocument()
      }
    )

    it('asks where a dropped folder goes on the step it was dropped on', () => {
      window.history.replaceState(null, '', '/app/projects/p1/setup?setup=reading')
      uploads({}, true)
      render(<IntakeSetup projectId="p1" collectionName="proj_1" initial={INTAKE_WAITING} projectClosed={false} />)
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('does not ask for the project folder again while the first files are being read', () => {
      window.history.replaceState(null, '', '/app/projects/p1/setup?setup=filing')
      uploads({ trackedFiles: [{ ...sent, status: 'ingesting', progress: 100 }] })
      render(<IntakeSetup projectId="p1" collectionName="proj_1" initial={INTAKE_WAITING} projectClosed={false} />)
      expect(screen.getByTestId('filing-arrived')).toHaveTextContent('The documents have arrived')
      expect(screen.queryByTestId('intake-upload-zone')).toBeNull()
    })
  })

  it('offers no upload on a closed project', async () => {
    render(<IntakeSetup projectId="p1" collectionName="proj_1" initial={INTAKE_WAITING} projectClosed />)
    await waitFor(() => expect(screen.getByTestId('intake-setup')).toBeInTheDocument())
    expect(screen.queryByTestId('intake-upload-zone')).toBeNull()
  })
})
