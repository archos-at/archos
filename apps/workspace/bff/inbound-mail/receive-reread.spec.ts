/**
 * @vitest-environment node
 *
 * Sweep 15's step (`./receive-reread.ts`, B3 of the 2026-11 ship review): a
 * text held unreadable because the Python reader did not answer is read again
 * while its mail waits, never left unreadable for good; a reader still down
 * leaves it to the sweep's lease, within the time the sweep has left; a person who decided the text first wins; a verified writer's
 * mail gets its sender's filing queued again, by name. The SQL's
 * compare-and-set is `sweep.integration.spec.ts`'s.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./read-client', async (importOriginal) => ({ ...(await importOriginal<typeof import('./read-client')>()), readMail: vi.fn() }))
vi.mock('./staging', () => ({ putStagedObject: vi.fn(async () => undefined), eraseStagedObjects: vi.fn(async () => []) }))
vi.mock('./sweep-repository', () => ({ recordReread: vi.fn(async () => true) }))
vi.mock('./repository', () => ({ findAddressToken: vi.fn(async () => 'abcdefgh2345') }))
vi.mock('./receive-sender', () => ({ queueSenderFiling: vi.fn(async () => undefined) }))
vi.mock('./screening', () => ({ mailScreeningFor: vi.fn(async () => ({ contentFindings: () => ['iban'] })) }))
vi.mock('@/lib/realtime/door-events', () => ({ publishProjectChanged: vi.fn() }))

import { MailReadRefusedError, readMail, unreadableRead, type MailRead } from './read-client'
import { queueSenderFiling } from './receive-sender'
import { rereadHeldText } from './receive-reread'
import { eraseStagedObjects, putStagedObject } from './staging'
import { recordReread, type UnreadText } from './sweep-repository'

const LEFT_MS = 30_000
const MAIL: UnreadText = {
  id: '3c2b1a00-0000-4000-8000-00000000a001',
  organizationId: 'org_01REREAD',
  projectId: '0e5b4f2e-1d7c-4c3a-9a51-2f0d8c6b7a10',
  addressId: '7a1f5c3e-8b2d-4e6f-9a0b-1c2d3e4f5a6b',
  rawFileId: 'raw-file-1',
  readFileId: 'read-file-old',
  readerFaultAt: new Date('2026-11-03T06:00:00Z'),
  receivedAt: new Date('2026-11-03T05:00:00Z'),
  senderClass: 'verified_writer',
}
const READ: MailRead = {
  ...unreadableRead('failed'),
  bodySource: 'plain',
  ownText: 'Bitte an project+nachbar.zzzzzzzzzzzz@example.org weiterleiten.',
  unreadable: false,
  unreadableReasons: [],
}

beforeEach(() => {
  vi.stubEnv('INBOUND_MAIL_DOMAIN', 'example.org')
  vi.mocked(readMail).mockResolvedValue(READ)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('a text the reader did not answer for', () => {
  it('is read again: its read.json and text part written, redacted and checked, and its sender’s filing queued again', async () => {
    expect(await rereadHeldText(MAIL, LEFT_MS)).toBe('read')

    const [staged, body] = vi.mocked(putStagedObject).mock.calls[0]!
    expect(staged).toMatchObject({ organizationId: MAIL.organizationId, projectId: MAIL.projectId })
    expect(staged.fileId).not.toBe(MAIL.readFileId)
    expect(Buffer.from(body).toString()).not.toContain('zzzzzzzzzzzz')
    expect(recordReread).toHaveBeenCalledWith(MAIL, expect.objectContaining({ readFileId: staged.fileId, riskFlags: [], contentFindings: ['iban'] }))
    expect(queueSenderFiling).toHaveBeenCalledWith(MAIL)
    expect(readMail).toHaveBeenCalledWith({ organizationId: MAIL.organizationId, fileId: 'raw-file-1' }, LEFT_MS)
  })

  it('forgets the read it replaces, once the mail names the new one', async () => {
    await rereadHeldText(MAIL, LEFT_MS)

    expect(eraseStagedObjects).toHaveBeenCalledWith(MAIL.organizationId, ['read-file-old'])
    expect(vi.mocked(recordReread).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(eraseStagedObjects).mock.invocationCallOrder[0]!)
  })

  it('waits again while the reader is still down, writing nothing', async () => {
    vi.mocked(readMail).mockRejectedValueOnce(new Error('the mail reader answered 503'))

    expect(await rereadHeldText(MAIL, LEFT_MS)).toBe('later')

    expect(putStagedObject).not.toHaveBeenCalled()
    expect(recordReread).not.toHaveBeenCalled()
  })

  it.each(['timeout', 'failed'] as const)('waits again when the reader answers that it %s, writing nothing', async (reason) => {
    vi.mocked(readMail).mockResolvedValueOnce(unreadableRead(reason))

    expect(await rereadHeldText(MAIL, LEFT_MS)).toBe('later')

    expect(putStagedObject).not.toHaveBeenCalled()
    expect(recordReread).not.toHaveBeenCalled()
    expect(queueSenderFiling).not.toHaveBeenCalled()
  })

  it('takes that answer after a day, so a mail no reader survives leaves the queue to the others', async () => {
    vi.mocked(readMail).mockResolvedValueOnce(unreadableRead('failed'))

    expect(await rereadHeldText({ ...MAIL, receivedAt: new Date('2026-11-02T06:00:00Z') }, LEFT_MS)).toBe('read')

    expect(recordReread).toHaveBeenCalledWith(expect.objectContaining({ id: MAIL.id }), expect.objectContaining({ riskFlags: ['unreadable'] }))
  })

  it('takes a refusal as the answer: unreadable for good, and never read again', async () => {
    vi.mocked(readMail).mockRejectedValueOnce(new MailReadRefusedError(422))

    expect(await rereadHeldText(MAIL, LEFT_MS)).toBe('read')

    expect(recordReread).toHaveBeenCalledWith(MAIL, expect.objectContaining({ riskFlags: ['unreadable'] }))
  })

  it('yields to a person who decided the text first, and queues nothing', async () => {
    vi.mocked(recordReread).mockResolvedValueOnce(false)

    expect(await rereadHeldText(MAIL, LEFT_MS)).toBe('gone')

    expect(queueSenderFiling).not.toHaveBeenCalled()
  })

  it('queues no sender’s filing for a mail that is not a verified writer’s', async () => {
    expect(await rereadHeldText({ ...MAIL, senderClass: 'external' }, LEFT_MS)).toBe('read')

    expect(queueSenderFiling).not.toHaveBeenCalled()
  })
})
