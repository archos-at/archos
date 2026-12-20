/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/inbound-mail/staging', () => ({
  readStagedObject: vi.fn(),
  eraseStagedObjects: vi.fn(async () => []),
}))
vi.mock('./write-repository', () => ({
  findEntry: vi.fn(),
  recordEntryOriginal: vi.fn(async () => undefined),
  forgetMovedRaw: vi.fn(async () => undefined),
}))
vi.mock('./repository', () => ({ findVisibleThread: vi.fn() }))
vi.mock('@/lib/inbound-mail/malware-scan', () => ({ scanForStorage: vi.fn() }))
vi.mock('@/lib/inbound-mail/access', () => ({ requireInboundMailEnabled: vi.fn() }))
vi.mock('@/lib/inbound-mail/decision', async () => {
  const { ConflictError } = await import('@/lib/api/errors')
  return {
    refusal: (reason: string, message: string, details = {}) =>
      new ConflictError(message, { reason, ...details }),
  }
})
vi.mock('@/lib/inbound-mail/service', () => ({
  heldBytesHeaders: (type: string, name: string) => ({
    'Content-Type': type,
    'Content-Disposition': `attachment; filename="${name}"`,
    'X-Content-Type-Options': 'nosniff',
  }),
}))
vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn(async () => ({ closed: false })),
}))
vi.mock('@/lib/authz/folder-access', () => ({ getHiddenFolderIds: vi.fn(async () => []) }))
vi.mock('@/lib/audit/after-commit', () => ({ recordAuditEventAfterCommit: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))

import { createHash } from 'node:crypto'
import { recordAuditEventAfterCommit } from '@/lib/audit/after-commit'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { MailThreadEntryRow } from '@/lib/db/schema/mail-thread'
import {
  heldMail,
  MAIL_ID,
  PERSON,
  PROJECT_ID,
  THREAD_ID,
} from '@/lib/inbound-mail/__fixtures__/review'
import { scanForStorage } from '@/lib/inbound-mail/malware-scan'
import { eraseStagedObjects, readStagedObject } from '@/lib/inbound-mail/staging'
import { finishOriginalMove, readEntryOriginal } from './originals'
import { findVisibleThread, type ThreadRow } from './repository'
import { findEntry, forgetMovedRaw, recordEntryOriginal } from './write-repository'

const ENTRY_ID = 'e1000000-0000-4000-8000-000000000184'
const RAW = new TextEncoder().encode(
  'From: p.weber@statik-weber.at\r\nSubject: Statik\r\n\r\nFreigegeben.\r\n'
)
const ORIGINAL_FILE = '5f0c1d2e-0000-4000-8000-0000000000e1'
const session = {
  userId: PERSON,
  organizationId: 'org_1',
  email: 'petra@example.test',
} as AuthorizedSession

describe('handing the raw message over as the entry’s original', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(readStagedObject).mockResolvedValue(RAW)
    vi.mocked(eraseStagedObjects).mockResolvedValue([])
  })

  it('records the raw file itself as the original, with its digest and scan, and only then forgets it on the mail', async () => {
    const mail = heldMail()
    expect(await finishOriginalMove(mail, { id: ENTRY_ID, originalFileId: null })).toBe('moved')
    expect(readStagedObject).toHaveBeenCalledWith(mail.organizationId, mail.rawFileId)
    expect(recordEntryOriginal).toHaveBeenCalledWith(ENTRY_ID, {
      originalFileId: mail.rawFileId,
      originalSha256: createHash('sha256').update(RAW).digest('hex'),
      originalBytes: RAW.byteLength,
      originalScanStatus: 'clean',
      originalScannedAt: mail.rawScannedAt,
    })
    expect(eraseStagedObjects).not.toHaveBeenCalled()
    expect(forgetMovedRaw).toHaveBeenCalledWith(MAIL_ID)
    expect(vi.mocked(recordEntryOriginal).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(forgetMovedRaw).mock.invocationCallOrder[0]!
    )
  })

  it('keeps the raw on the mail when its bytes cannot be read', async () => {
    vi.mocked(readStagedObject).mockRejectedValueOnce(new Error('no longer held'))
    await expect(
      finishOriginalMove(heldMail(), { id: ENTRY_ID, originalFileId: null })
    ).rejects.toThrow(/no longer held/)
    expect(recordEntryOriginal).not.toHaveBeenCalled()
    expect(forgetMovedRaw).not.toHaveBeenCalled()
  })

  it('finishes a hand-over that stopped after the record: the file is the original now, so it is not erased', async () => {
    const mail = heldMail()
    expect(await finishOriginalMove(mail, { id: ENTRY_ID, originalFileId: mail.rawFileId })).toBe(
      'moved'
    )
    expect(recordEntryOriginal).not.toHaveBeenCalled()
    expect(eraseStagedObjects).not.toHaveBeenCalled()
    expect(forgetMovedRaw).toHaveBeenCalledWith(MAIL_ID)
  })

  it('erases a raw the entry does not name: its original is another file', async () => {
    const mail = heldMail()
    expect(await finishOriginalMove(mail, { id: ENTRY_ID, originalFileId: ORIGINAL_FILE })).toBe(
      'moved'
    )
    expect(eraseStagedObjects).toHaveBeenCalledWith(mail.organizationId, [mail.rawFileId])
    expect(forgetMovedRaw).toHaveBeenCalledWith(MAIL_ID)
  })

  it('keeps the raw on the mail while it could not be erased, for the next run', async () => {
    vi.mocked(eraseStagedObjects).mockResolvedValueOnce([heldMail().rawFileId!])
    await expect(
      finishOriginalMove(heldMail(), { id: ENTRY_ID, originalFileId: ORIGINAL_FILE })
    ).rejects.toThrow(/could not be erased/)
    expect(forgetMovedRaw).not.toHaveBeenCalled()
  })

  it('does nothing once the raw is gone', async () => {
    expect(
      await finishOriginalMove(heldMail({ rawFileId: null }), {
        id: ENTRY_ID,
        originalFileId: ORIGINAL_FILE,
      })
    ).toBe('already')
    expect(readStagedObject).not.toHaveBeenCalled()
  })
})

describe('downloading a filed message’s original', () => {
  const entry = (overrides: Partial<MailThreadEntryRow> = {}) =>
    ({
      id: ENTRY_ID,
      threadId: THREAD_ID,
      senderTrust: 'external_verified',
      organizationId: 'org_1',
      originalFileId: ORIGINAL_FILE,
      ...overrides,
    }) as MailThreadEntryRow
  const read = () => readEntryOriginal(session, PROJECT_ID, THREAD_ID, ENTRY_ID)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(findVisibleThread).mockResolvedValue({ id: THREAD_ID } as ThreadRow)
    vi.mocked(findEntry).mockResolvedValue(entry())
    vi.mocked(readStagedObject).mockResolvedValue(RAW)
    vi.mocked(scanForStorage).mockResolvedValue({
      status: 'clean',
      engine: 'ClamAV 1.5.4/28157',
      signature: null,
      scannedAt: new Date(),
    })
  })

  it('serves it clean, as a download never sniffed, scanned on this request and recorded', async () => {
    const response = await read()
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('message/rfc822')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(RAW)
    expect(readStagedObject).toHaveBeenCalledWith('org_1', ORIGINAL_FILE)
    expect(scanForStorage).toHaveBeenCalledWith(RAW)
    expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'mail_thread.original_read',
        targetId: ENTRY_ID,
        metadata: { projectId: PROJECT_ID, scan: 'clean' },
      })
    )
  })

  it.each(['infected', 'failed'] as const)(
    'refuses %s with 409 original_not_clean, and records the attempt',
    async (status) => {
      vi.mocked(scanForStorage).mockResolvedValueOnce({
        status,
        engine: null,
        signature: status === 'infected' ? 'Eicar' : null,
        scannedAt: new Date(),
      })
      await expect(read()).rejects.toMatchObject({
        status: 409,
        details: { reason: 'original_not_clean', scan: status },
      })
      expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: { projectId: PROJECT_ID, scan: status } })
      )
    }
  )

  it('answers `gone` for a message without an original (an archive entry)', async () => {
    vi.mocked(findEntry).mockResolvedValueOnce(entry({ originalFileId: null }))
    await expect(read()).rejects.toMatchObject({ details: { reason: 'gone' } })
    expect(scanForStorage).not.toHaveBeenCalled()
  })

  it('is not found for a thread the reader may not read, or a message of another thread', async () => {
    vi.mocked(findVisibleThread).mockResolvedValueOnce(null)
    await expect(read()).rejects.toMatchObject({ status: 404 })
    vi.mocked(findEntry).mockResolvedValueOnce(entry({ threadId: 'another-thread' }))
    await expect(read()).rejects.toMatchObject({ status: 404 })
    expect(readStagedObject).not.toHaveBeenCalled()
  })
})
