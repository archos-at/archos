/**
 * @vitest-environment node
 *
 * The receive job against REAL mail: messages built and DKIM-signed by the
 * hostile corpus's builders (`__fixtures__/hostile.ts`), verified by mailauth
 * against a fake DNS, parsed by postal-mime, screened by the office's real
 * rules. The database, the file service, the scanner and the Python reader are
 * stood in for (an in-memory row, a map of files), so each case reads as what
 * the job leaves behind:
 *
 * - the raw message is scanned before the mail is `waiting`, and a failed
 *   scan still holds it (never lost, never clean);
 * - auto-replies are dropped, their raw message erased by its file id (a legal
 *   hold defers the erasure);
 * - a mail nobody can read is held `unreadable` on the last attempt, and only
 *   then;
 * - B8: another office's project address never reaches what a person reads
 *   (subject, participants, text, quotes and their headers), the receiving
 *   address does;
 * - the PII canary: a sender, subject, file name and token never reach a log,
 *   PostHog or the audit trail;
 * - the follow job is queued only when D31's conditions 1–6 hold;
 * - a mail whose DKIM fails is held like any other (the NEGATIVE).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InboundMailRow, NewInboundMailPartRow } from '@/lib/db/schema/inbound-mail'
import type { MalwareScanVerdict } from '@/lib/malware-scan/types'


const state = vi.hoisted(() => ({
  row: null as InboundMailRow | null,
  parts: [] as NewInboundMailPartRow[],
  objects: new Map<string, Uint8Array>(),
  erased: [] as string[],
  calls: [] as string[],
  threadCandidates: [] as unknown[],
  filedMessages: [] as unknown[],
  followContext: null as unknown,
  dns: null as unknown,
  held: false,
  forwardedFrom: [] as string[],
}))

vi.mock('./repository', () => ({
  findMailForReceive: vi.fn(async () => (state.row ? { ...state.row } : null)),
  findAddressToken: vi.fn(async () => 'abcdefgh2345'),
  findForwardedFrom: vi.fn(async () => state.forwardedFrom),
  recordRawScan: vi.fn(async (_id: string, scan: { status: string; engine: string | null; scannedAt: Date }) => {
    state.calls.push(`scan:${scan.status}`)
    if (state.row?.status === 'received') Object.assign(state.row, { rawScanStatus: scan.status, rawScanEngine: scan.engine, rawScannedAt: scan.scannedAt })
  }),
  dropMail: vi.fn(async (_id: string, input: { reason: string; erasureDeferred: boolean }) => {
    state.calls.push(`drop:${input.reason}`)
    if (!state.row || state.row.status !== 'received') return false
    Object.assign(state.row, {
      status: 'dropped',
      droppedReason: input.reason,
      envelopeFrom: null,
      rawFileId: input.erasureDeferred ? state.row.rawFileId : null,
      erasureDeferredAt: input.erasureDeferred ? new Date() : null,
    })
    return true
  }),
  findThreadCandidates: vi.fn(async () => state.threadCandidates),
  findFiledMessages: vi.fn(async () => state.filedMessages),
  findScreenedDuplicates: vi.fn(async () => new Map()),
  findScreenedRevisionCandidates: vi.fn(async () => new Map()),
  findThreadFollowContext: vi.fn(async () => state.followContext),
  holdMail: vi.fn(async (_id: string, fields: Record<string, unknown>, parts: NewInboundMailPartRow[]) => {
    state.calls.push('hold')
    if (!state.row || state.row.status !== 'received') return false
    if (state.row.rawScanStatus === 'pending') throw new Error('CHECK inbound_mails_waiting_is_scanned')
    Object.assign(state.row, fields, { status: 'waiting', receiveProgress: null })
    state.parts = parts
    return true
  }),
  findPartSummaries: vi.fn(async () =>
    state.parts.map((part) => ({ kind: part.kind, riskFlags: part.riskFlags ?? [], contentFindings: part.contentFindings ?? [] })),
  ),
  markNotified: vi.fn(async () => {
    state.calls.push('notified')
    if (state.row) state.row.notifiedAt = new Date()
  }),
  keepReceiveProgress: vi.fn(async (_id: string, progress: Record<string, unknown>) => {
    if (state.row?.status === 'received') state.row.receiveProgress = JSON.parse(JSON.stringify(progress))
  }),
}))
vi.mock('./staging', () => ({
  readStagedObject: vi.fn(async (_organizationId: string, fileId: string) => {
    const bytes = state.objects.get(fileId)
    if (!bytes) throw new Error(`no file ${fileId}`)
    return bytes
  }),
  putStagedObject: vi.fn(async (staged: { fileId: string }, body: Uint8Array) => {
    state.objects.set(staged.fileId, body)
  }),
  eraseStagedObjects: vi.fn(async (_organizationId: string, fileIds: string[]) => {
    for (const fileId of fileIds) {
      state.erased.push(fileId)
      state.objects.delete(fileId)
    }
    return []
  }),
}))
vi.mock('@/lib/malware-scan/client', () => ({ scanForMalware: vi.fn() }))
vi.mock('./read-client', async (importOriginal) => ({ ...(await importOriginal<typeof import('./read-client')>()), readMail: vi.fn() }))
vi.mock('./sender-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sender-auth')>()
  return {
    ...actual,
    authenticateSender: vi.fn((raw: Uint8Array, options: Parameters<typeof actual.authenticateSender>[1]) =>
      actual.authenticateSender(raw, { ...options, resolver: (state.dns as { resolver: never }).resolver }),
    ),
  }
})
vi.mock('@/lib/documents/accepted-types', () => ({
  acceptedTypesForOrganization: vi.fn(async () => ['.pdf', '.docx', '.txt', '.md', '.csv', '.xlsx', '.pptx']),
}))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(), loadOrganizationDirectoryStrict: vi.fn() }))
vi.mock('@/lib/upload-screening/service', async () => {
  const { SUGGESTED_SCREENING_POLICY } = await import('@/lib/upload-screening/policy')
  return { gatePolicy: vi.fn(async () => SUGGESTED_SCREENING_POLICY) }
})
vi.mock('./sweep-erasure-repository', () => ({
  takeReleasedErasure: vi.fn(async (erasure: { id: string; rawFile: string | null }) => {
    state.calls.push('take')
    const row = state.row
    if (state.held || !row || row.status !== 'dropped' || !row.erasureDeferredAt || row.rawFileId !== erasure.rawFile) return false
    Object.assign(row, { rawFileId: null, erasureDeferredAt: null })
    return true
  }),
  returnReleasedErasure: vi.fn(async (erasure: { rawFile: string | null }, kept: string[]) => {
    if (!state.row) return
    Object.assign(state.row, { rawFileId: erasure.rawFile && kept.includes(erasure.rawFile) ? erasure.rawFile : null, erasureDeferredAt: new Date() })
  }),
}))
vi.mock('@/lib/audit/after-commit', () => ({ recordAuditEventAfterCommit: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/realtime/door-events', () => ({ publishProjectChanged: vi.fn() }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJobIfAbsent: vi.fn(async () => true) }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSession: vi.fn() }))
vi.mock('./announce', () => ({ announceWaiting: vi.fn(async () => true), announceHeld: vi.fn(async () => true) }))
vi.mock('@/lib/authz/project-membership', () => ({ userHoldsProjectPermissionStrict: vi.fn(async () => false) }))
vi.mock('./receive-original', () => ({ recordOriginal: vi.fn(async () => 'none') }))
vi.mock('./receive-repository', () => ({ findAddressToken: vi.fn(async () => 'abcdefgh2345') }))
vi.mock('./receive-original-repository', () => ({
  recordOriginalFields: vi.fn(async (_id: string, fields: Partial<InboundMailRow>) => {
    if (state.row?.status === 'received') Object.assign(state.row, fields)
  }),
}))

import { captureServer } from '@/lib/analytics/posthog-server'
import { recordAuditEventAfterCommit } from '@/lib/audit/after-commit'
import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { enqueueJobIfAbsent } from '@/lib/jobs-queue/enqueue'
import { scanForMalware } from '@/lib/malware-scan/client'
import { loadOrganizationDirectory, loadOrganizationDirectoryStrict } from '@/lib/sharing/directory'
import {
  attachment,
  BODY,
  bytes,
  forwarded,
  fakeDns,
  INBOUND_DOMAIN,
  keyFor,
  MEMBER_DOMAIN,
  message,
  multipart,
  OTHER_TENANT_ADDRESS,
  pdf,
  PROJECT_ADDRESS,
  RECEIVED,
  sign,
} from './__fixtures__/hostile'
import { userHoldsProjectPermissionStrict as userHoldsProjectPermission } from '@/lib/authz/project-membership'
import { exchangeRedirect, OFFICE_PROJECT_MAILBOX, SRS_ENVELOPE } from './__fixtures__/exchange-redirect'
import { announceHeld, announceWaiting } from './announce'
import { readMail, type MailRead } from './read-client'
import { authenticateSender } from './sender-auth'
import { recordOriginal } from './receive-original'
import { RECEIVE_FAULT_BUDGET, RECEIVE_FAULT_WAITS_MS } from './receive-faults'
import { dropMail, findAddressToken, findThreadCandidates } from './repository'
import { eraseStagedObjects } from './staging'
import { ATTACHMENT_SCANS_IN_FLIGHT, inboundMailJobId, runInboundMailReceive } from './receive-job'

const ORG = 'org_01RECEIVEJOB'
const PROJECT = '0e5b4f2e-1d7c-4c3a-9a51-2f0d8c6b7a10'
const MAIL = '3c2b1a00-0000-4000-8000-00000000a001'
const ADDRESS = '7a1f5c3e-8b2d-4e6f-9a0b-1c2d3e4f5a6b'
const RAW_FILE = '5f0c1d2e-0000-4000-8000-0000000000f1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const MEMBER_ID = 'user_01HZX3Y4Z5A6B7C8D9E0F1G2H3'
const FOLLOWER_ID = 'user_01HZX3Y4Z5A6B7C8D9E0F1G2H4'
const THREAD = '9d8c7b6a-0000-4000-8000-0000000000aa'
const NOT_LAST = { last: false }
const LAST = { last: true }

const CLEAN: MalwareScanVerdict = {
  status: 'clean',
  engine: { version: 'ClamAV 1.5.4', signatures: 28157, signaturesPublishedAt: new Date('2026-09-28T00:00:00Z') },
}

function read(overrides: Partial<MailRead> = {}): MailRead {
  return {
    readerVersion: 1,
    bodySource: 'plain',
    ownText: 'Hallo, anbei die Unterlagen.',
    ownTextTruncated: false,
    split: true,
    signatureRemoved: true,
    quoted: [],
    quotedTruncated: false,
    calendar: [],
    calendarTruncated: false,
    encrypted: false,
    unreadableReasons: [],
    unreadable: false,
    ...overrides,
  }
}

function receivedRow(overrides: Partial<InboundMailRow> = {}): InboundMailRow {
  return {
    id: MAIL,
    organizationId: ORG,
    projectId: PROJECT,
    addressId: ADDRESS,
    status: 'received',
    deliveryKey: 'a'.repeat(64),
    envelopeFrom: 'bounce@buero-muster.at',
    rawSizeBytes: 2048,
    rawFileId: RAW_FILE,
    readFileId: null,
    rawScanStatus: 'pending',
    rawScanEngine: null,
    rawScanSignature: null,
    rawScannedAt: null,
    rawScanAttempts: 0,
    messageId: null,
    inReplyTo: [],
    referenceIds: [],
    threadIndexGuid: null,
    baseSubject: null,
    threadMatch: [],
    senderAddress: null,
    senderName: null,
    subject: null,
    participants: [],
    participantDomains: [],
    recipientCount: 0,
    senderTrust: null,
    senderUserId: null,
    senderClass: null,
    senderReason: null,
    signerDomain: null,
    signedHeaders: [],
    senderFlags: [],
    authenticationResults: null,
    automatic: false,
    droppedReason: null,
    sentAt: null,
    sentAtHeader: null,
    receivedAt: RECEIVED,
    expiresAt: new Date(RECEIVED.getTime() + 30 * 86_400_000),
    settledAt: null,
    notifiedAt: null,
    expiringNotifiedAt: null,
    notStaged: [],
    ignored: {},
    erasureDeferredAt: null,
    originalMovePendingAt: null,
    originalAuthorAddress: null,
    originalAuthorName: null,
    originalSentAt: null,
    originalSubject: null,
    originalMessageId: null,
    originalSource: null,
    readerFaultAt: null,
    receiveProgress: null,
    createdAt: RECEIVED,
    updatedAt: RECEIVED,
    ...overrides,
  }
}

function receive(raw: string, overrides: Partial<InboundMailRow> = {}) {
  state.objects.set(RAW_FILE, bytes(raw))
  state.row = receivedRow(overrides)
}

const run = (attempt = NOT_LAST, faults?: number) => runInboundMailReceive(ORG, { mailId: MAIL, projectId: PROJECT, faults }, attempt)
const waitDays = () => (new Date(heldRow().expiresAt).getTime() - new Date(heldRow().receivedAt).getTime()) / 86_400_000
const heldRow = () => state.row as InboundMailRow
const stagedRead = () => JSON.parse(Buffer.from(state.objects.get(heldRow().readFileId ?? '') ?? new Uint8Array()).toString()) as MailRead
const jobKinds = () => vi.mocked(enqueueJobIfAbsent).mock.calls.map(([job]) => job.kind)

let infoSpy: ReturnType<typeof vi.spyOn>
const infoLines = () => infoSpy

beforeEach(() => {
  Object.assign(state, {
    row: null,
    parts: [],
    objects: new Map(),
    erased: [],
    calls: [],
    threadCandidates: [],
    filedMessages: [],
    followContext: null,
    forwardedFrom: [],
    dns: fakeDns({ ...keyFor(MEMBER_DOMAIN), ...keyFor('statik-weber.at') }),
    held: false,
  })
  vi.stubEnv('INBOUND_MAIL_DOMAIN', INBOUND_DOMAIN)
  vi.mocked(scanForMalware).mockResolvedValue(CLEAN)
  vi.mocked(readMail).mockResolvedValue(read())
  const directory = new Map([
    [MEMBER_ID, { userId: MEMBER_ID, email: 'Anna@Buero-Muster.at', name: 'Anna Muster', profilePictureUrl: null }],
    [FOLLOWER_ID, { userId: FOLLOWER_ID, email: 'max@buero-muster.at', name: 'Max', profilePictureUrl: null }],
  ])
  vi.mocked(loadOrganizationDirectory).mockResolvedValue(directory)
  vi.mocked(loadOrganizationDirectoryStrict).mockResolvedValue(directory)
  vi.mocked(resolvePinnedRequesterSession).mockResolvedValue({
    userId: FOLLOWER_ID,
    email: 'max@buero-muster.at',
    name: null,
    accessToken: '',
    organizationId: ORG,
    organizationMembershipId: 'om_01',
    role: 'member',
    permissions: [],
    featureFlags: null,
  } as unknown as AuthorizedSession)
  infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('the receive job holds a mail for a person', () => {
  it('holds a member’s signed mail with its text and attachment, scanned, labelled and announced', async () => {
    receive(await sign(message(multipart('mixed', [BODY, attachment('S-101_C.pdf', 'application/pdf', pdf('S-101 C'))]))))

    await run()

    const row = heldRow()
    expect(row).toMatchObject({
      status: 'waiting',
      rawScanStatus: 'clean',
      rawScanEngine: 'ClamAV 1.5.4/28157',
      senderTrust: 'member_verified',
      senderUserId: MEMBER_ID,
      senderReason: 'dkim_pass',
      signerDomain: MEMBER_DOMAIN,
      senderAddress: 'anna@buero-muster.at',
      subject: 'Einreichplan',
      baseSubject: 'einreichplan',
      messageId: 'm1@buero-muster.at',
      readFileId: expect.stringMatching(UUID),
      automatic: false,
    })
    expect(row.senderFlags).toEqual([])
    expect(row.signedHeaders).toEqual(expect.arrayContaining(['from', 'subject', 'date', 'message-id', 'to']))
    expect(row.authenticationResults).not.toMatch(/spf=/i)
    expect(state.parts.map((part) => [part.position, part.kind, part.scanStatus])).toEqual([
      [0, 'message', 'not_applicable'],
      [1, 'attachment', 'clean'],
    ])
    expect(state.parts[1]).toMatchObject({
      filename: 'S-101_C.pdf',
      fileId: expect.stringMatching(UUID),
      scanEngine: 'ClamAV 1.5.4/28157',
    })
    expect(state.objects.get(state.parts[1].fileId ?? '')).toBeDefined()
    expect(new Set([RAW_FILE, row.readFileId, state.parts[1].fileId]).size).toBe(3)
    expect(stagedRead().ownText).toBe('Hallo, anbei die Unterlagen.')
    expect(announceWaiting).toHaveBeenCalledWith(expect.objectContaining({ mailId: MAIL, senderTrust: 'member_verified' }))
    expect(jobKinds()).toEqual(['inbound_mail_suggest'])
    expect(vi.mocked(enqueueJobIfAbsent).mock.calls[0][0]).toMatchObject({ jobId: inboundMailJobId('suggest', MAIL) })
    expect(row.notifiedAt).not.toBeNull()
  })

  it('scans the whole raw message before the mail is waiting, and holds it on a failed scan (never clean)', async () => {
    vi.mocked(scanForMalware).mockResolvedValue({ status: 'failed', failure: 'unavailable', detail: null, engine: null })
    receive(await sign(message()))

    await run()

    expect(state.calls.indexOf('scan:failed')).toBeLessThan(state.calls.indexOf('hold'))
    expect(heldRow()).toMatchObject({ status: 'waiting', rawScanStatus: 'failed' })
  })

  it('scans every attachment on its own, and an infected one waits for a dismissal only', async () => {
    vi.mocked(scanForMalware).mockResolvedValueOnce(CLEAN).mockResolvedValueOnce({ ...CLEAN, status: 'infected', signature: 'Eicar-Test-Signature' })
    receive(await sign(message(multipart('mixed', [BODY, attachment('Plan.pdf', 'application/pdf', pdf('x'))]))))

    await run()

    expect(state.parts[1]).toMatchObject({ scanStatus: 'infected', scanSignature: 'Eicar-Test-Signature' })
  })

  it('scans at most four attachments at once, within clamd’s queue (S2)', async () => {
    let inFlight = 0
    let most = 0
    vi.mocked(scanForMalware).mockImplementation(async () => {
      most = Math.max(most, ++inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return CLEAN
    })
    const files = Array.from({ length: 12 }, (_, index) => attachment(`S-${100 + index}.pdf`, 'application/pdf', pdf(`S-${index}`)))
    receive(await sign(message(multipart('mixed', [BODY, ...files]))))

    await run()

    expect(state.parts.filter((part) => part.kind === 'attachment')).toHaveLength(12)
    expect(most).toBe(ATTACHMENT_SCANS_IN_FLIGHT)
    expect(ATTACHMENT_SCANS_IN_FLIGHT).toBeLessThanOrEqual(4)
  })

  it('holds a mail whose DKIM fails like any other: labelled, never refused (NEGATIVE)', async () => {
    state.dns = fakeDns({})
    receive(await sign(message()))

    await run()

    expect(heldRow()).toMatchObject({ status: 'waiting', senderTrust: 'member_unverified', senderUserId: MEMBER_ID })
    expect(heldRow().senderReason).not.toBe('dkim_pass')
  })

  it('labels an unsigned stranger external_unverified and still asks for a suggestion', async () => {
    receive(message(BODY, { From: 'Wer Auch Immer <x@stranger.example>' }))

    await run()

    expect(heldRow()).toMatchObject({ status: 'waiting', senderTrust: 'external_unverified', senderUserId: null })
    expect(jobKinds()).toContain('inbound_mail_suggest')
    expect(announceWaiting).toHaveBeenCalledTimes(1)
  })

  it('flags an attachment the Namensprüfung stops, and keeps it a part (flag, not drop)', async () => {
    receive(await sign(message(multipart('mixed', [BODY, attachment('Honorarnote_Mai.pdf', 'application/pdf', pdf('h'))]))))

    await run()

    expect(state.parts[1].riskFlags).toContain('name_stop')
    expect(state.parts[1].nameStopTerms).toEqual(['Honorar'])
  })

  it('records the content check of the own text, after the reader removed the signature', async () => {
    vi.mocked(readMail).mockResolvedValue(read({ ownText: 'Bitte überweisen an AT61 1904 3002 3457 3201.' }))
    receive(await sign(message()))

    await run()

    expect(state.parts[0].contentFindings).toEqual(['iban'])
  })

  it('sets message_id_reused when the project has the id, and already_filed when it has the message', async () => {
    state.filedMessages = [{ entryId: 'e1', threadId: THREAD, source: 'inbound', ownTextSha256: '0'.repeat(64) }]
    receive(await sign(message()))
    await run()
    expect(heldRow().senderFlags).toContain('message_id_reused')

    state.filedMessages = [{ entryId: 'e1', threadId: THREAD, source: 'archive', ownTextSha256: '0'.repeat(64) }]
    receive(await sign(message()))
    await run()
    expect(heldRow().senderFlags).toContain('already_filed')
  })

  it('stores the thread match as ids and strengths only', async () => {
    state.threadCandidates = [
      {
        threadId: THREAD,
        baseSubject: 'einreichplan',
        threadIndexGuid: null,
        receivedIds: ['m0@buero-muster.at'],
        referencedIds: [],
        participants: [],
        lastEntryAt: RECEIVED,
      },
    ]
    receive(await sign(message(BODY, { 'In-Reply-To': '<m0@buero-muster.at>', References: '<m0@buero-muster.at>', Subject: 'AW: Einreichplan' })))

    await run()

    expect(heldRow().threadMatch).toEqual([{ threadId: THREAD, strength: 'reference', headers: ['in-reply-to', 'references'] }])
  })
})

describe('automatic mail', () => {
  it('drops an auto-reply unseen and erases its raw message by its key', async () => {
    receive(message(BODY, { 'Auto-Submitted': 'auto-replied', Subject: 'Abwesend' }))

    await run()

    expect(heldRow()).toMatchObject({ status: 'dropped', droppedReason: 'auto_reply', rawFileId: null, envelopeFrom: null })
    expect(state.erased).toEqual([RAW_FILE])
    expect(announceWaiting).not.toHaveBeenCalled()
    expect(captureServer).toHaveBeenCalledWith(expect.objectContaining({ event: 'inbound_mail_dropped', properties: { reason: 'auto_reply' } }))
  })

  it('drops an auto-reply whose header block holds a line that is no field: the line is skipped, not every header check', async () => {
    receive(message(BODY, { 'Auto-Submitted': 'auto-replied', Subject: 'Abwesend' }).replace('\r\nSubject:', '\r\nX-Mailer broken line\r\nSubject:'))

    await run()

    expect(heldRow()).toMatchObject({ status: 'dropped', droppedReason: 'auto_reply' })
  })

  it('holds an auto-reply that carries an attachment, flagged automatic, instead of erasing it unseen', async () => {
    receive(message(multipart('mixed', [BODY, attachment('Plan_S-101.pdf', 'application/pdf', pdf('S-101'))]), { 'Auto-Submitted': 'auto-replied' }))

    await run()

    expect(heldRow()).toMatchObject({ status: 'waiting', automatic: true })
    expect(state.parts.map((part) => part.filename)).toEqual([null, 'Plan_S-101.pdf'])
    expect(state.erased).toEqual([])
    expect(jobKinds()).not.toContain('inbound_mail_suggest')
  })

  it('keeps the raw message of a dropped mail under a legal hold, for the deferred erasure', async () => {
    state.held = true
    receive(message(BODY, { 'Auto-Submitted': 'auto-replied' }))

    await run()

    expect(heldRow()).toMatchObject({ status: 'dropped', rawFileId: RAW_FILE })
    expect(heldRow().erasureDeferredAt).not.toBeNull()
    expect(state.erased).toEqual([])
  })

  it('marks the mail dropped before it erases anything, so a failure in between never leaves an empty held mail', async () => {
    vi.mocked(dropMail).mockRejectedValueOnce(new TypeError('a bug'))
    receive(message(BODY, { 'Auto-Submitted': 'auto-replied' }))

    await expect(run(NOT_LAST)).rejects.toThrow('a bug')
    expect(state.erased).toEqual([])
    expect(state.objects.has(RAW_FILE)).toBe(true)

    await run(LAST)
    expect(heldRow()).toMatchObject({ status: 'dropped', rawFileId: null })
    expect(state.calls.filter((call) => call !== 'scan:clean')).toEqual(['drop:auto_reply', 'take'])
    expect(state.erased).toEqual([RAW_FILE])
  })

  it('records a drop whose erasure the store refused, and leaves the raw key to the released-erasure sweep', async () => {
    vi.mocked(eraseStagedObjects).mockImplementationOnce(async (_organizationId: string, fileIds: readonly string[]) => [...fileIds])
    receive(message(BODY, { 'Auto-Submitted': 'auto-replied' }))

    await run(LAST)

    expect(heldRow()).toMatchObject({ status: 'dropped', rawFileId: RAW_FILE })
    expect(heldRow().erasureDeferredAt).not.toBeNull()
    expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ dropped: 'auto_reply' }) }))
    expect(captureServer).toHaveBeenCalledWith(expect.objectContaining({ event: 'inbound_mail_dropped' }))
  })

  it('holds list mail, marked automatic and announced, with no model spent on it', async () => {
    receive(await sign(message(BODY, { 'List-Id': '<news.example.org>' })))

    await run()

    expect(heldRow()).toMatchObject({ status: 'waiting', automatic: true })
    expect(jobKinds()).not.toContain('inbound_mail_suggest')
    expect(announceWaiting).toHaveBeenCalledWith(expect.objectContaining({ automatic: true }))
  })
})

describe('mail is never lost to a parser bug', () => {
  it('holds the mail unreadable on the last attempt when a bug throws, the sender as judged before it', async () => {
    vi.mocked(findThreadCandidates).mockRejectedValueOnce(new TypeError('a bug')).mockRejectedValueOnce(new TypeError('a bug'))
    receive(await sign(message()))

    await expect(run(NOT_LAST)).rejects.toThrow('a bug')
    expect(heldRow().status).toBe('received')

    expect(await run(LAST)).toMatchObject({ done: true })
    expect(heldRow()).toMatchObject({ status: 'waiting', senderTrust: 'member_verified', senderUserId: MEMBER_ID, senderClass: 'office_member' })
    expect(heldRow()).toMatchObject({ readFileId: null, rawScanStatus: 'clean' })
    expect(waitDays()).toBe(30)
    expect(state.parts).toHaveLength(1)
    expect(state.parts[0].riskFlags).toEqual(['unreadable'])
    expect(announceWaiting).toHaveBeenCalledTimes(1)
  })

  it('logs and reports a bug on the last attempt by its class only, whether the mail was held or not', async () => {
    const bug = new TypeError('a bug about anna@buero-muster.at')
    vi.mocked(recordOriginal).mockRejectedValueOnce(bug).mockRejectedValueOnce(bug)
    receive(await sign(message()))

    await expect(run(NOT_LAST)).rejects.toThrow('a bug')
    expect(captureServer).not.toHaveBeenCalledWith(expect.objectContaining({ event: 'inbound_mail_receive_failed' }))

    expect(await run(LAST)).toMatchObject({ done: true })
    expect(captureServer).toHaveBeenCalledWith({
      event: 'inbound_mail_receive_failed',
      distinctId: null,
      organizationId: ORG,
      properties: { error: 'TypeError', held: true },
    })
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain(`mail ${MAIL} failed on its last attempt (TypeError); held as unreadable`)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('anna@')
  })

  it('reports a bug in reading on the last attempt too, where the job holds the mail itself', async () => {
    vi.mocked(findThreadCandidates).mockRejectedValueOnce(new RangeError('a bug'))
    receive(await sign(message()))

    await run(LAST)

    expect(captureServer).toHaveBeenCalledWith(expect.objectContaining({ event: 'inbound_mail_receive_failed', properties: { error: 'RangeError', held: true } }))
  })

  it('holds the mail unreadable on the last attempt when its raw message cannot be read at all, so no dead job leaves it received', async () => {
    receive(await sign(message()))
    state.objects.delete(RAW_FILE)

    await expect(run(NOT_LAST)).rejects.toThrow('no file')
    expect(heldRow().status).toBe('received')

    expect(await run(LAST)).toMatchObject({ done: true })
    expect(heldRow().status).toBe('waiting')
    expect(heldRow()).toMatchObject({ readFileId: null })
    expect(state.parts).toHaveLength(1)
    expect(state.parts[0].riskFlags).toEqual(['unreadable'])
  })

  it('holds a mail whose sender was never judged as unchecked for 30 days, never as an outsider’s 14', async () => {
    vi.mocked(findAddressToken).mockResolvedValueOnce(null)
    receive(await sign(message()))

    await run(LAST)

    expect(heldRow()).toMatchObject({ status: 'waiting', senderTrust: 'external_unverified', senderClass: 'external' })
    expect(heldRow().senderFlags).toContain('sender_unchecked')
    expect(waitDays()).toBe(30)
  })

  it('announces a mail an earlier run held but did not announce, and never twice', async () => {
    receive(await sign(message()))
    await run()
    expect(announceWaiting).toHaveBeenCalledTimes(1)

    await run()
    expect(announceWaiting).toHaveBeenCalledTimes(1)

    state.row = { ...heldRow(), notifiedAt: null }
    await run()
    expect(announceWaiting).toHaveBeenCalledTimes(2)
  })
})

describe('B8: another office’s project address never reaches what a person reads', () => {
  const OTHER_TOKEN = OTHER_TENANT_ADDRESS.split('@')[0].split('.').pop() as string

  it('redacts it in the subject, the participants, the text, every quote and its header; keeps the receiving one', async () => {
    vi.mocked(readMail).mockResolvedValue(
      read({
        ownText: `Bitte auch an ${OTHER_TENANT_ADDRESS} und ${PROJECT_ADDRESS}.`,
        quoted: [{ header: `Am 1.10.2026 schrieb Nachbar <${OTHER_TENANT_ADDRESS}>:`, text: `Kopie an ${OTHER_TENANT_ADDRESS}` }],
        calendar: [
          {
            method: 'REQUEST',
            summary: `Termin ${OTHER_TENANT_ADDRESS}`,
            start: null,
            end: null,
            allDay: false,
            location: OTHER_TENANT_ADDRESS,
            status: null,
            organizerName: null,
            recurring: false,
          },
        ],
      }),
    )
    receive(
      await sign(
        message(BODY, {
          Subject: `Fwd: ${OTHER_TENANT_ADDRESS}`,
          Cc: `Nachbar <${OTHER_TENANT_ADDRESS}>, Statik <weber@statik-weber.at>`,
        }),
      ),
    )

    await run()

    const visible = JSON.stringify([heldRow(), stagedRead(), state.parts])
    expect(visible).not.toContain(OTHER_TOKEN)
    expect(stagedRead().ownText).toContain(PROJECT_ADDRESS)
    expect(stagedRead().quoted[0].header).toContain('nachbar.…@example.org')
    expect(heldRow().participants.map((participant) => participant.address)).toEqual(['anna@buero-muster.at', 'weber@statik-weber.at'])
    expect(heldRow().participantDomains).toEqual([MEMBER_DOMAIN, 'statik-weber.at'])
  })
})

describe('the recipient count (review D, finding 6)', () => {
  it('counts To and Cc without the project addresses, as the participants hold them, so a follow can tell none was cut', async () => {
    receive(await sign(message(BODY, { Cc: `Nachbar <${OTHER_TENANT_ADDRESS}>, Statik <weber@statik-weber.at>` })))

    await run()

    const recipients = heldRow().participants.filter((participant) => participant.role === 'to' || participant.role === 'cc')
    expect(heldRow().recipientCount).toBe(1)
    expect(recipients).toHaveLength(heldRow().recipientCount)
  })
})

describe('the PII canary', () => {
  it('lets no sender, subject, file name, address or token reach a log line, PostHog or the audit trail', async () => {
    const canaries = ['Zebulon Quixote', 'Kanarienvogel-Betreff', 'Flamingo-Rechnungsliste.pdf', 'quixote@canary-domain.example', 'abcdefgh2345']
    receive(
      message(multipart('mixed', [BODY, attachment(canaries[2], 'application/pdf', pdf('c'))]), {
        From: `${canaries[0]} <${canaries[3]}>`,
        Subject: canaries[1],
      }),
    )
    await run()
    vi.mocked(readMail).mockRejectedValue(new Error(`reader failed on ${canaries[1]}`))
    receive(message(BODY, { From: `${canaries[0]} <${canaries[3]}>`, Subject: canaries[1] }))
    expect(await run(LAST)).toMatchObject({ done: false })
    await run(LAST, RECEIVE_FAULT_BUDGET)
    receive(message(BODY, { From: `${canaries[0]} <${canaries[3]}>`, 'Auto-Submitted': 'auto-replied' }))
    await run()

    const outbound = JSON.stringify([
      infoLines().mock.calls,
      vi.mocked(console.warn).mock.calls,
      vi.mocked(console.error).mock.calls.map((call) => call.map(String)),
      vi.mocked(captureServer).mock.calls,
      vi.mocked(recordAuditEventAfterCommit).mock.calls,
    ])
    for (const canary of canaries) expect(outbound, canary).not.toContain(canary)
    expect(vi.mocked(recordAuditEventAfterCommit).mock.calls.map(([event]) => event.action)).toEqual([
      'inbound_mail.received',
      'inbound_mail.received',
      'inbound_mail.received',
    ])
  })
})

describe('following: the follow job is queued only when D31’s conditions 1–6 hold', () => {
  const REFERENCE_HEADERS = { 'In-Reply-To': '<m0@buero-muster.at>', References: '<m0@buero-muster.at>', Subject: 'AW: Einreichplan' }

  beforeEach(() => {
    state.threadCandidates = [
      {
        threadId: THREAD,
        baseSubject: 'einreichplan',
        threadIndexGuid: null,
        receivedIds: ['m0@buero-muster.at'],
        referencedIds: [],
        participants: ['anna@buero-muster.at'],
        lastEntryAt: RECEIVED,
      },
    ]
    state.followContext = {
      threadId: THREAD,
      participantDomains: [MEMBER_DOMAIN],
      participantAddresses: [],
      follows: [
        { id: 'f0000000-0000-4000-8000-000000000001', userId: FOLLOWER_ID, createdAt: new Date(RECEIVED.getTime() - 86_400_000), expiresAt: new Date(Date.now() + 86_400_000), endedAt: null },
      ],
    }
  })

  it('queues it, as the follower, for a verified reply whose thread headers are signed', async () => {
    receive(await sign(message(BODY, REFERENCE_HEADERS)))

    await run()

    expect(jobKinds()).toContain('inbound_mail_follow')
    const follow = vi.mocked(enqueueJobIfAbsent).mock.calls.find(([job]) => job.kind === 'inbound_mail_follow')?.[0]
    expect(follow).toMatchObject({
      jobId: inboundMailJobId('follow', MAIL),
      payload: { mailId: MAIL, projectId: PROJECT, followId: 'f0000000-0000-4000-8000-000000000001', requester: { userId: FOLLOWER_ID }, waits: 0 },
    })
  })

  it('queues the suggestion first, so the follow job finds it open and waits for it before deciding the attachments', async () => {
    receive(await sign(message(BODY, REFERENCE_HEADERS)))

    await run()

    expect(jobKinds().filter((kind) => kind === 'inbound_mail_suggest' || kind === 'inbound_mail_follow')).toEqual([
      'inbound_mail_suggest',
      'inbound_mail_follow',
    ])
  })

  it('does not queue it when the References were added outside the signature', async () => {
    receive(await sign(message(BODY, REFERENCE_HEADERS), { headerList: 'from:to:subject:date:message-id' }))

    await run()

    expect(jobKinds()).not.toContain('inbound_mail_follow')
  })

  it('does not queue it when a new domain joins the conversation', async () => {
    receive(await sign(message(BODY, { ...REFERENCE_HEADERS, Cc: 'neu@new-party.example' })))

    await run()

    expect(jobKinds()).not.toContain('inbound_mail_follow')
  })

  it('does not queue it for an unverified sender, nor without a follow', async () => {
    state.dns = fakeDns({})
    receive(await sign(message(BODY, REFERENCE_HEADERS)))
    await run()
    expect(jobKinds()).not.toContain('inbound_mail_follow')

    state.dns = fakeDns(keyFor(MEMBER_DOMAIN))
    state.followContext = { threadId: THREAD, participantDomains: [MEMBER_DOMAIN], participantAddresses: [], follows: [] }
    receive(await sign(message(BODY, REFERENCE_HEADERS)))
    await run()
    expect(jobKinds()).not.toContain('inbound_mail_follow')
  })

  it('does not queue it when the follower left the organization', async () => {
    vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(null)
    receive(await sign(message(BODY, REFERENCE_HEADERS)))

    await run()

    expect(jobKinds()).not.toContain('inbound_mail_follow')
  })
})

describe('a job that has nothing to do', () => {
  it('leaves a mail of another project, organization or status alone', async () => {
    receive(await sign(message()), { projectId: 'ffffffff-0000-4000-8000-000000000000' })
    await run()
    expect(state.calls).toEqual([])

    receive(await sign(message()), { status: 'dropped' })
    await run()
    expect(state.calls).toEqual([])
  })
})

describe('the sender rule: the class the hold writes (ADR-0137, amendment of 2026-11-03)', () => {
  const DAY = 86_400_000
  beforeEach(() => {
    vi.mocked(userHoldsProjectPermission).mockReset().mockResolvedValue(false)
  })
  const writes = () => vi.mocked(userHoldsProjectPermission).mockImplementation(async (_org, _project, userId, permission) =>
    userId === MEMBER_ID && permission === 'project:documents:write')

  it('a writer’s signed mail is a verified writer’s: its sender’s filing is queued by name, nothing is announced yet', async () => {
    writes()
    receive(await sign(message(multipart('mixed', [BODY, attachment('S-101_C.pdf', 'application/pdf', pdf('S-101 C'))]))))

    await run()

    expect(heldRow()).toMatchObject({ status: 'waiting', senderTrust: 'member_verified', senderClass: 'verified_writer' })
    expect(new Date(heldRow().expiresAt).getTime() - new Date(heldRow().receivedAt).getTime()).toBe(30 * DAY)
    expect(jobKinds()).toEqual(['inbound_mail_suggest', 'inbound_mail_sender_file'])
    expect(vi.mocked(enqueueJobIfAbsent).mock.calls[1][0]).toMatchObject({
      jobId: inboundMailJobId('sender', MAIL),
      payload: { mailId: MAIL, projectId: PROJECT, waits: 0 },
    })
    expect(announceWaiting).not.toHaveBeenCalled()
    expect(announceHeld).not.toHaveBeenCalled()
  })

  it('a writer’s mail an Outlook rule redirects from the office’s registered project mailbox is filed directly, by its own signature', async () => {
    writes()
    state.forwardedFrom = [OFFICE_PROJECT_MAILBOX]
    receive(await exchangeRedirect(await sign(message(BODY, { To: OFFICE_PROJECT_MAILBOX }))), { envelopeFrom: SRS_ENVELOPE })

    await run()

    expect(vi.mocked(authenticateSender).mock.calls[0][1]).toMatchObject({ forwardedFrom: [OFFICE_PROJECT_MAILBOX] })
    expect(heldRow()).toMatchObject({ status: 'waiting', senderTrust: 'member_verified', signerDomain: MEMBER_DOMAIN, senderClass: 'verified_writer', automatic: false })
    expect(heldRow().senderFlags).toEqual([])
    expect(jobKinds()).toContain('inbound_mail_sender_file')
  })

  it('the same redirected mail, its project mailbox not registered, waits for its writer as addressed to others', async () => {
    writes()
    receive(await exchangeRedirect(await sign(message(BODY, { To: OFFICE_PROJECT_MAILBOX }))), { envelopeFrom: SRS_ENVELOPE })

    await run()

    expect(heldRow()).toMatchObject({ senderTrust: 'member_verified', senderClass: 'unverified_writer' })
    expect(heldRow().senderFlags).toEqual(['not_addressed_to_project', 'bcc_own'])
    expect(jobKinds()).not.toContain('inbound_mail_sender_file')
  })

  it('a writer’s mail whose signature fails waits for that writer, who is asked whether they sent it', async () => {
    writes()
    state.dns = fakeDns({})
    receive(await sign(message()))

    await run()

    expect(heldRow()).toMatchObject({ senderTrust: 'member_unverified', senderClass: 'unverified_writer', senderUserId: MEMBER_ID })
    expect(jobKinds()).not.toContain('inbound_mail_sender_file')
    expect(announceWaiting).toHaveBeenCalledOnce()
    expect(announceHeld).toHaveBeenCalledWith(expect.objectContaining({ mailId: MAIL, senderClass: 'unverified_writer', senderUserId: MEMBER_ID }))
  })

  it('a spoofed From of a real writer, unsigned, is never a verified writer’s', async () => {
    writes()
    receive(message(BODY, { From: 'Anna Muster <anna@buero-muster.at>' }))

    await run()

    expect(heldRow()).toMatchObject({ senderTrust: 'member_unverified', senderClass: 'unverified_writer' })
    expect(jobKinds()).not.toContain('inbound_mail_sender_file')
  })

  it('a writer’s signed mail replayed (its Message-ID already in the project) waits for that writer', async () => {
    writes()
    state.filedMessages = [{ entryId: 'e1', threadId: THREAD, source: 'inbound', ownTextSha256: '0'.repeat(64) }]
    receive(await sign(message()))

    await run()

    expect(heldRow().senderFlags).toContain('message_id_reused')
    expect(heldRow()).toMatchObject({ senderTrust: 'member_verified', senderClass: 'unverified_writer' })
    expect(jobKinds()).not.toContain('inbound_mail_sender_file')
  })

  it('a member without write rights waits for the project’s writers, and hears why', async () => {
    receive(await sign(message()))

    await run()

    expect(heldRow()).toMatchObject({ senderTrust: 'member_verified', senderClass: 'office_member' })
    expect(announceHeld).toHaveBeenCalledWith(expect.objectContaining({ senderClass: 'office_member' }))
  })

  it('a write check WorkOS does not answer is retried, never frozen as no write right (S7)', async () => {
    vi.mocked(userHoldsProjectPermission).mockRejectedValueOnce(new Error('WorkOS unavailable'))
    writes()
    receive(await sign(message()))

    expect(await run()).toMatchObject({ done: false, payload: { faults: 1 } })
    expect(heldRow().status).toBe('received')

    await run(NOT_LAST, 1)
    expect(heldRow()).toMatchObject({ status: 'waiting', senderClass: 'verified_writer' })
    expect(heldRow().senderFlags).not.toContain('sender_unchecked')
  })

  it('an outsider’s mail waits 14 days, and nobody outside the office hears of it', async () => {
    receive(message(BODY, { From: 'Wer Auch Immer <x@stranger.example>' }))

    await run()

    expect(heldRow()).toMatchObject({ senderTrust: 'external_unverified', senderClass: 'external' })
    expect(new Date(heldRow().expiresAt).getTime() - new Date(heldRow().receivedAt).getTime()).toBe(14 * DAY)
    expect(announceHeld).toHaveBeenCalledWith(expect.objectContaining({ senderClass: 'external', senderUserId: null }))
  })
})

describe('B2: an attached original’s Message-ID never drops a delivery', () => {
  const REAL_ID = 'real-bescheid-123@ma37.wien.gv.at'
  const decisionMail = (body: string) =>
    [
      'From: Mag. Anna Huber <anna.huber@ma37.wien.gv.at>',
      'To: anna@buero-muster.at',
      'Subject: Bescheid',
      `Message-ID: <${REAL_ID}>`,
      'Date: Mon, 21 Sep 2026 09:15:00 +0200',
      '',
      body,
    ].join('\r\n')
  beforeEach(async () => {
    const actual = await vi.importActual<typeof import('./receive-original')>('./receive-original')
    vi.mocked(recordOriginal).mockImplementation(actual.recordOriginal)
    vi.mocked(userHoldsProjectPermission).mockImplementation(async (_org, _project, userId, permission) =>
      userId === MEMBER_ID && permission === 'project:documents:write')
  })

  it('holds an outsider’s junk claiming a real original, and then the architect’s real forward of it (suppression)', async () => {
    receive(
      message(multipart('mixed', [BODY, forwarded(decisionMail('gefälscht'))]), { From: 'x@stranger.example', 'Message-ID': '<junk@stranger.example>' }),
    )
    await run()
    expect(heldRow()).toMatchObject({ status: 'waiting', senderClass: 'external', originalMessageId: REAL_ID })

    receive(await sign(message(multipart('mixed', [BODY, forwarded(decisionMail('Der Bescheid.'))]), { Subject: 'WG: Bescheid' })))
    await run()
    expect(heldRow()).toMatchObject({ status: 'waiting', droppedReason: null, senderClass: 'verified_writer', originalMessageId: REAL_ID })
    expect(jobKinds()).toContain('inbound_mail_sender_file')
    expect(captureServer).not.toHaveBeenCalledWith(expect.objectContaining({ event: 'inbound_mail_dropped' }))
  })

  it('holds a colleague’s mail that attaches an original the project holds, with its own text and new attachment', async () => {
    receive(
      await sign(
        message(multipart('mixed', [BODY, attachment('Antwort_v2.pdf', 'application/pdf', pdf('Antwort v2')), forwarded(decisionMail('Der Bescheid.'))]), {
          Subject: 'Antwortentwurf',
        }),
      ),
    )

    await run()

    expect(heldRow()).toMatchObject({ status: 'waiting', originalMessageId: REAL_ID })
    expect(state.parts.map((part) => part.kind)).toEqual(['message', 'attachment'])
    expect(state.parts[1]).toMatchObject({ filename: 'Antwort_v2.pdf' })
    expect(stagedRead().ownText).toBe('Hallo, anbei die Unterlagen.')
  })
})

describe('B3: a dependency that does not answer spends no attempt and freezes no degraded verdict', () => {
  const SPENT = RECEIVE_FAULT_BUDGET
  beforeEach(() => {
    vi.mocked(userHoldsProjectPermission).mockReset().mockImplementation(async (_org, _project, userId, permission) =>
      userId === MEMBER_ID && permission === 'project:documents:write')
  })

  it('waits a fault out over about six hours, doubling from a minute, and gives the attempt back each time', async () => {
    vi.mocked(loadOrganizationDirectoryStrict).mockRejectedValue(new Error('WorkOS 503'))
    receive(await sign(message()))
    const before = Date.now()

    const first = await run(LAST)
    expect(first).toMatchObject({ done: false, payload: { mailId: MAIL, projectId: PROJECT, faults: 1 } })
    expect((first as { notBefore: Date }).notBefore.getTime() - before).toBeGreaterThanOrEqual(60_000)
    expect(heldRow().status).toBe('received')
    expect(RECEIVE_FAULT_WAITS_MS.reduce((sum, wait) => sum + wait, 0) / 3_600_000).toBeCloseTo(6.05, 1)

    const later = await run(LAST, SPENT - 1)
    expect(later).toMatchObject({ done: false, payload: { faults: SPENT } })
    expect((later as { notBefore: Date }).notBefore.getTime() - Date.now()).toBeGreaterThan(59 * 60_000)
    expect(heldRow().status).toBe('received')
  })

  it('directory down for the whole budget: a member’s mail is held unchecked for 30 days, never an outsider’s', async () => {
    vi.mocked(loadOrganizationDirectoryStrict).mockRejectedValue(new Error('WorkOS 503'))
    receive(await sign(message()))

    expect(await run(LAST, SPENT)).toMatchObject({ done: true })

    expect(heldRow()).toMatchObject({ status: 'waiting', senderTrust: 'external_verified', senderClass: 'external' })
    expect(heldRow().senderFlags).toContain('sender_unchecked')
    expect(waitDays()).toBe(30)
    expect(jobKinds()).not.toContain('inbound_mail_sender_file')
  })

  it('a write check down for the whole budget: held unchecked for the writers, not frozen as “no write rights”', async () => {
    vi.mocked(userHoldsProjectPermission).mockRejectedValue(new Error('WorkOS 503'))
    receive(await sign(message()))

    expect(await run(NOT_LAST)).toMatchObject({ done: false })
    await run(NOT_LAST, SPENT)

    expect(heldRow()).toMatchObject({ status: 'waiting', senderTrust: 'member_verified', senderClass: 'office_member' })
    expect(heldRow().senderFlags).toContain('sender_unchecked')
    expect(waitDays()).toBe(30)
  })

  it('DNS for DKIM down: waited out, then a verified writer’s mail once it answers', async () => {
    state.dns = fakeDns({ ...keyFor(MEMBER_DOMAIN) }, [`sel._domainkey.${MEMBER_DOMAIN}`])
    receive(await sign(message()))

    expect(await run(LAST)).toMatchObject({ done: false, payload: { dkimFaults: 1 } })
    expect(heldRow().status).toBe('received')

    state.dns = fakeDns({ ...keyFor(MEMBER_DOMAIN) })
    await runInboundMailReceive(ORG, { mailId: MAIL, projectId: PROJECT, dkimFaults: 1 }, LAST)
    expect(heldRow()).toMatchObject({ status: 'waiting', senderClass: 'verified_writer' })
  })

  it('DNS for DKIM down: two short waits of its own, then the transient reason stands, the long budget untouched (R2)', async () => {
    state.dns = fakeDns({ ...keyFor(MEMBER_DOMAIN) }, [`sel._domainkey.${MEMBER_DOMAIN}`])
    receive(await sign(message()))
    const before = Date.now()

    const first = await run(NOT_LAST)
    expect(first).toMatchObject({ done: false, payload: { dkimFaults: 1 } })
    expect((first as { payload: { faults?: number } }).payload.faults).toBeUndefined()
    const wait = (first as { notBefore: Date }).notBefore.getTime() - before
    expect(wait).toBeGreaterThanOrEqual(2 * 60_000)
    expect(wait).toBeLessThan(3 * 60_000)
    expect(await runInboundMailReceive(ORG, { mailId: MAIL, projectId: PROJECT, dkimFaults: 1 }, NOT_LAST)).toMatchObject({
      done: false,
      payload: { dkimFaults: 2 },
    })
    expect(heldRow().status).toBe('received')

    expect(await runInboundMailReceive(ORG, { mailId: MAIL, projectId: PROJECT, dkimFaults: 2 }, NOT_LAST)).toMatchObject({ done: true })
    expect(heldRow()).toMatchObject({ status: 'waiting', senderReason: 'dkim_temperror', senderClass: 'unverified_writer' })
  })

  it('a verifier that throws is a verdict, not a fault: held unverified at once, and logged by the mail’s id (R2)', async () => {
    const { authenticateSender } = await import('./sender-auth')
    vi.mocked(authenticateSender).mockResolvedValueOnce({
      fromAddress: 'anna@buero-muster.at',
      fromDomain: 'buero-muster.at',
      verified: false,
      reason: 'verifier_error',
      signerDomain: null,
      signedHeaders: [],
      signedRecipientNamesProject: false,
      authenticationResults: '',
    })
    receive(await sign(message()))

    expect(await run(NOT_LAST)).toMatchObject({ done: true })
    expect(heldRow()).toMatchObject({ status: 'waiting', senderReason: 'verifier_error' })
    expect(heldRow().senderClass).not.toBe('verified_writer')
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain(`mail ${MAIL}: the verifier threw`)
  })

  it('the reader down: waited out; past the budget the text waits unreadable with reader_fault_at, the class kept', async () => {
    vi.mocked(readMail).mockRejectedValue(new Error('the mail reader answered 503'))
    receive(await sign(message()))

    expect(await run(LAST)).toMatchObject({ done: false, payload: { faults: 1 } })
    expect(heldRow().status).toBe('received')

    await run(LAST, SPENT)
    expect(heldRow()).toMatchObject({ status: 'waiting', senderClass: 'verified_writer' })
    expect(heldRow().readerFaultAt).toBeInstanceOf(Date)
    expect(state.parts[0]).toMatchObject({ kind: 'message', riskFlags: ['unreadable'] })
  })

  it.each(['timeout', 'failed'] as const)('a reader whose reading process answered %s holds the text with reader_fault_at, so sweep 15 reads it again', async (reason) => {
    vi.mocked(readMail).mockResolvedValue(read({ bodySource: 'none', ownText: '', unreadableReasons: [reason], unreadable: true }))
    receive(await sign(message()))

    expect(await run()).toMatchObject({ done: true })
    expect(heldRow()).toMatchObject({ status: 'waiting' })
    expect(heldRow().readerFaultAt).toBeInstanceOf(Date)
    expect(state.parts[0].riskFlags).toEqual(['unreadable'])
  })

  it('a text the reader read and found too large is its answer, no re-read due', async () => {
    vi.mocked(readMail).mockResolvedValue(read({ bodySource: 'none', ownText: '', unreadableReasons: ['message_too_large'], unreadable: true }))
    receive(await sign(message()))

    await run()

    expect(heldRow()).toMatchObject({ status: 'waiting', readerFaultAt: null })
  })

  it('a reader that refuses the request (422) is no fault: unreadable at once, no re-read due', async () => {
    const { MailReadRefusedError } = await import('./read-client')
    vi.mocked(readMail).mockRejectedValue(new MailReadRefusedError(422))
    receive(await sign(message()))

    expect(await run()).toMatchObject({ done: true })
    expect(heldRow()).toMatchObject({ status: 'waiting', readerFaultAt: null })
    expect(state.parts[0].riskFlags).toEqual(['unreadable'])
  })

  it('the file service down while staging: waited out, nothing held', async () => {
    const { putStagedObject } = await import('./staging')
    vi.mocked(putStagedObject).mockRejectedValueOnce(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))
    receive(await sign(message(multipart('mixed', [BODY, attachment('S-101_C.pdf', 'application/pdf', pdf('S-101 C'))]))))

    expect(await run(LAST)).toMatchObject({ done: false, payload: { faults: 1 } })
    expect(heldRow().status).toBe('received')
  })

  it('takes back what a run staged when a later file is refused: a retry stores under new ids', async () => {
    const { putStagedObject } = await import('./staging')
    vi.mocked(putStagedObject)
      .mockImplementationOnce(async (staged, body) => {
        state.objects.set(staged.fileId, body)
      })
      .mockRejectedValueOnce(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))
    receive(await sign(message(multipart('mixed', [BODY, attachment('S-101_C.pdf', 'application/pdf', pdf('S-101 C'))]))))

    expect(await run(LAST)).toMatchObject({ done: false, payload: { faults: 1 } })
    expect([...state.objects.keys()]).toEqual([RAW_FILE])
    expect(state.erased).toHaveLength(2)
  })

  it('takes back what a run staged when the mail was no longer its to hold', async () => {
    const { holdMail } = await import('./repository')
    vi.mocked(holdMail).mockResolvedValueOnce(false)
    receive(await sign(message(multipart('mixed', [BODY, attachment('S-101_C.pdf', 'application/pdf', pdf('S-101 C'))]))))

    await run()
    expect([...state.objects.keys()]).toEqual([RAW_FILE])
    expect(state.erased).toHaveLength(2)
  })

  it('a run after a fault reuses the sender’s authentication and each scan, and scans again only what failed (R10)', async () => {
    const { authenticateSender } = await import('./sender-auth')
    vi.mocked(readMail).mockRejectedValueOnce(new Error('the mail reader answered 503'))
    vi.mocked(scanForMalware)
      .mockResolvedValueOnce(CLEAN) // the raw message
      .mockResolvedValueOnce(CLEAN)
      .mockResolvedValueOnce({ status: 'failed', failure: 'unavailable', detail: null, engine: null })
    receive(
      await sign(
        message(multipart('mixed', [BODY, attachment('S-101_C.pdf', 'application/pdf', pdf('S-101 C')), attachment('S-102_A.pdf', 'application/pdf', pdf('S-102 A'))])),
      ),
    )

    expect(await run(NOT_LAST)).toMatchObject({ done: false, payload: { faults: 1 } })
    expect(vi.mocked(authenticateSender)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(scanForMalware)).toHaveBeenCalledTimes(3)
    expect(heldRow().receiveProgress).toMatchObject({ authentication: { reason: 'dkim_pass' } })

    expect(await run(NOT_LAST, 1)).toMatchObject({ done: true })
    expect(vi.mocked(authenticateSender)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(scanForMalware)).toHaveBeenCalledTimes(4)
    expect(heldRow()).toMatchObject({ status: 'waiting', senderClass: 'verified_writer', receiveProgress: null })
    expect(state.parts.filter((part) => part.kind === 'attachment').map((part) => part.scanStatus)).toEqual(['clean', 'clean'])
  })

  it('asks DNS for DKIM again after a fault when its verdict was transient, never reusing it (R10)', async () => {
    const { authenticateSender } = await import('./sender-auth')
    state.dns = fakeDns({ ...keyFor(MEMBER_DOMAIN) }, [`sel._domainkey.${MEMBER_DOMAIN}`])
    receive(await sign(message()))

    expect(await run(NOT_LAST)).toMatchObject({ done: false, payload: { dkimFaults: 1 } })
    expect(heldRow().receiveProgress).not.toHaveProperty('authentication')

    state.dns = fakeDns({ ...keyFor(MEMBER_DOMAIN) })
    await runInboundMailReceive(ORG, { mailId: MAIL, projectId: PROJECT, dkimFaults: 1 }, NOT_LAST)
    expect(vi.mocked(authenticateSender)).toHaveBeenCalledTimes(2)
    expect(heldRow()).toMatchObject({ status: 'waiting', senderReason: 'dkim_pass' })
  })

  it('a file service that answers 5xx or times out is a fault; one that answers 4xx, or a request Node refuses to send, is not (R1)', async () => {
    const { isFileServiceFault } = await import('./receive-faults')
    const { FilesRefusal } = await import('@/lib/files/client')
    const status = (code: number) => new FilesRefusal('upload', code, { error: code >= 500 ? 'unavailable' : 'bad_request', message: 'store' })
    expect([500, 502, 503, 408, 429].map((code) => isFileServiceFault(status(code)))).toEqual([true, true, true, true, true])
    expect(isFileServiceFault(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))).toBe(true)
    expect(isFileServiceFault(new Error('wrapped', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) }))).toBe(true)

    expect([400, 403, 404, 411].map((code) => isFileServiceFault(status(code)))).toEqual([false, false, false, false])
    expect(isFileServiceFault(Object.assign(new TypeError('Invalid character in header content'), { code: 'ERR_INVALID_CHAR' }))).toBe(false)
    expect(isFileServiceFault(new Error('a bug'))).toBe(false)
  })

  it('a file service it cannot reach is a file service fault, never the database', async () => {
    const { dependencyOf, isFileServiceFault } = await import('./receive-faults')
    const { FilesUnreachable } = await import('@/lib/files/client')
    const fetchFailed = new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND files'), { code: 'ENOTFOUND' }) })

    expect(isFileServiceFault(new FilesUnreachable('upload', 'TIMEOUT', new DOMException('aborted', 'AbortError')))).toBe(true)
    expect(dependencyOf(new FilesUnreachable('upload', 'ENOTFOUND', fetchFailed))).toBe('file_service')
    expect(dependencyOf(fetchFailed)).toBeNull()
  })

  it('a store that refuses one object spends attempts, not six hours, and the last one holds the mail (R1)', async () => {
    const { putStagedObject } = await import('./staging')
    const { FilesRefusal } = await import('@/lib/files/client')
    const refused = () => new FilesRefusal('upload', 400, { error: 'bad_request', message: 'Bad Request' })
    vi.mocked(putStagedObject).mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused())
    receive(await sign(message(multipart('mixed', [BODY, attachment('S-101_C.pdf', 'application/pdf', pdf('S-101 C'))]))))

    await expect(run(NOT_LAST)).rejects.toThrow('Bad Request')
    expect(heldRow().status).toBe('received')

    expect(await run(LAST)).toMatchObject({ done: true })
    expect(heldRow()).toMatchObject({ status: 'waiting', senderClass: 'verified_writer' })
    expect(state.parts[0]).toMatchObject({ kind: 'message', riskFlags: ['unreadable'] })
  })

  it('stages an attachment whose Content-Type Node would refuse as a header as application/octet-stream (R1)', async () => {
    const { validateHeaderValue } = await import('node:http')
    const { putStagedObject } = await import('./staging')
    vi.mocked(putStagedObject).mockImplementation(async (staged, body, contentType) => {
      validateHeaderValue('content-type', contentType)
      state.objects.set(staged.fileId, body)
    })
    receive(await sign(message(multipart('mixed', [BODY, attachment('Schnee.pdf', 'application/pdf☃', pdf('snow'))]))))

    expect(await run(NOT_LAST)).toMatchObject({ done: true })
    expect(heldRow().status).toBe('waiting')
    expect(state.parts[1]).toMatchObject({ kind: 'attachment', filename: 'Schnee.pdf', contentType: 'application/octet-stream' })
  })
})
