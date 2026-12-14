import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { FIXTURE_USER_ID, HISTORY } from '@/app/dev/_fixtures/upload-batches'
import type { TrackedFile } from '@/features/documents/types'
import { UploadTray } from '@/features/documents/components/upload-tray'
import { UploadHistoryList } from '@/features/uploads/components/upload-history'

const LONG_NAME = 'Brandschutzkonzept-Gesamtfassade-Revision-Ostseite-final-2026.pdf'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/office-shelf',
  useSearchParams: () => new URLSearchParams(''),
}))

vi.mock('@/features/documents/hooks/use-office-shelf-documents', () => ({
  useOfficeShelfDocuments: () => ({
    uploadFiles: vi.fn(),
    cancelUpload: vi.fn(),
    retryFile: vi.fn(),
    trackedFiles: [],
    isUploading: false,
    isPolling: false,
    error: null,
    clearError: vi.fn(),
  }),
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

vi.mock('@/features/documents/orchestrator', () => ({
  UploadOrchestrator: { watchDocuments: vi.fn() },
}))

vi.mock('@/adapters/api/upload-screening-client', () => ({
  requestQuarantineRelease: vi.fn(async () => ({ notified: 1 })),
  getQuarantineReviewAccess: vi.fn(async () => ({ canReview: false, canAskForReview: true })),
  releaseQuarantinedDocument: vi.fn(async () => ({ status: 'processing' })),
}))

describe('upload tray rows', () => {
  const tracked: TrackedFile = {
    id: 'f1',
    fileName: LONG_NAME,
    fileSize: 4_000_000,
    status: 'uploading',
    progress: 0,
    collectionName: 'proj-1',
  } as TrackedFile

  beforeEach(() => {
    render(createElement(UploadTray, { files: [tracked], onRetry: vi.fn() }))
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('keeps the end of a file name', () => {
    const row = screen.getByTestId('upload-row')
    const tail = row.querySelector('[data-part="tail"]')
    expect(tail).not.toBeNull()
    const tailText = tail?.textContent ?? ''
    expect(tailText.length).toBeGreaterThan(0)
    expect(LONG_NAME.endsWith(tailText)).toBe(true)
  })
})

describe('upload history rows', () => {
  it('keeps the summary link inside the content, so the pills get the whole row', () => {
    render(createElement(UploadHistoryList, { uploads: HISTORY, currentUserId: FIXTURE_USER_ID }))
    for (const entry of HISTORY) {
      const row = screen.getByTestId(`upload-history-row-${entry.id}`)
      expect(row.querySelector('[data-slot="item-actions"]')).toBeNull()
    }
    const own = screen.getByTestId(`upload-history-open-${HISTORY[0].id}`)
    expect(own.closest('[data-slot="item-content"]')).not.toBeNull()
  })
})
