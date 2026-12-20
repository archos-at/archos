import { render, screen, waitFor } from '@/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

  it('offers no upload on a closed project', async () => {
    render(<IntakeSetup projectId="p1" collectionName="proj_1" initial={INTAKE_WAITING} projectClosed />)
    await waitFor(() => expect(screen.getByTestId('intake-setup')).toBeInTheDocument())
    expect(screen.queryByTestId('intake-upload-zone')).toBeNull()
  })
})
