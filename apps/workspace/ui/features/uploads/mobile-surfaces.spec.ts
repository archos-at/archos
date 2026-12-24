import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import type { TrackedFile } from '@/features/documents/types'
import { UploadTray } from '@/features/documents/components/upload-tray'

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
