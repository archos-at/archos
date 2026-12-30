import type { JSX } from 'react'
import { render, screen, waitFor } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INTAKE_WAITING } from '@/app/dev/_fixtures/project-intake'
import type { ProjectIntakeClient } from '@/lib/project-intake/client'
import type { IntakeView } from '@/lib/project-intake/types'
import { useIntake } from '../hooks/use-intake'
import { IntakeSetupSession } from './intake-setup'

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
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

const INITIAL: IntakeView = INTAKE_WAITING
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

function Setup({ projectClosed = false, get }: { projectClosed?: boolean; get?: ProjectIntakeClient['get'] }): JSX.Element {
  const client = get && ({ get } as ProjectIntakeClient)
  const intake = useIntake({ projectId: 'p1', initial: INITIAL, client })
  return <IntakeSetupSession intake={intake} projectId="p1" collectionName="proj_1" projectClosed={projectClosed} />
}

describe('IntakeSetupSession', () => {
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
      'shows each file and its progress on the %s step',
      (step) => {
        window.history.replaceState(null, '', `/app/projects/p1/setup?setup=${step}`)
        uploads({ trackedFiles: [sent], isUploading: true })
        render(<Setup />)
        expect(screen.getByTestId('intake-setup')).toHaveAttribute('data-step', step)
        expect(screen.getByRole('main')).toHaveTextContent('Lageplan.pdf')
        expect(screen.getByTestId('upload-tray-track')).toHaveAttribute('aria-valuenow', '40')
      }
    )

    it('says on the step itself which file was refused', () => {
      uploads({ error: '„tool.exe“ is not supported', clearError: vi.fn() })
      render(<Setup />)
      expect(screen.getByRole('main')).toHaveTextContent('„tool.exe“ is not supported')
    })

    it('asks what the project holds as soon as the files are up, also when nothing is left to read', async () => {
      const get = vi.fn(async () => INITIAL)
      uploads({ trackedFiles: [sent], isUploading: true })
      const { rerender } = render(<Setup get={get} />)
      expect(get).not.toHaveBeenCalled()
      uploads({ trackedFiles: [{ ...sent, status: 'success' }], isUploading: false })
      rerender(<Setup get={get} />)
      await waitFor(() => expect(get).toHaveBeenCalled())
    })

    it('asks where a dropped folder goes on the step it was dropped on', () => {
      window.history.replaceState(null, '', '/app/projects/p1/setup?setup=reading')
      uploads({}, true)
      render(<Setup />)
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('does not ask for the project folder again while the first files are being read', () => {
      window.history.replaceState(null, '', '/app/projects/p1/setup?setup=filing')
      uploads({ trackedFiles: [{ ...sent, status: 'ingesting', progress: 100 }] })
      render(<Setup />)
      expect(screen.getByTestId('filing-arrived')).toHaveTextContent('The documents have arrived')
      expect(screen.queryByTestId('intake-upload-zone')).toBeNull()
    })
  })

  it('offers no upload on a closed project', async () => {
    render(<Setup projectClosed />)
    await waitFor(() => expect(screen.getByTestId('intake-setup')).toBeInTheDocument())
    expect(screen.queryByTestId('intake-upload-zone')).toBeNull()
  })
})
