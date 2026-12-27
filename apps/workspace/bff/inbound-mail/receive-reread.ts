import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { publishProjectChanged } from '@/lib/realtime/door-events'
import { inboundMailDomain, redactProjectAddresses } from './address'
import { isReaderFault, MailReadRefusedError, readMail, redactRead, unreadableRead, type MailRead } from './read-client'
import { findAddressToken } from './repository'
import { queueSenderFiling } from './receive-sender'
import { mailScreeningFor } from './screening'
import { eraseStagedObjects, putStagedObject } from './staging'
import { recordReread, type UnreadText } from './sweep-repository'

const READER_FAULT_FINAL_AFTER_MS = 24 * 60 * 60 * 1000

export type RereadOutcome = 'read' | 'later' | 'gone'

export async function rereadHeldText(mail: UnreadText, timeoutMs: number): Promise<RereadOutcome> {
  const domain = inboundMailDomain()
  if (!domain) throw new Error('INBOUND_MAIL_DOMAIN is not set: a held mail cannot be read')
  const read = await readAgain(mail, timeoutMs)
  if (!read) return 'later'

  const token = await findAddressToken(mail.addressId)
  const redacted = redactRead(read, (text) => redactProjectAddresses(text, domain, token))
  const screening = await mailScreeningFor(mail.organizationId, mail.projectId)
  const readFileId = randomUUID()
  await putStagedObject(
    { organizationId: mail.organizationId, projectId: mail.projectId, fileId: readFileId },
    Buffer.from(JSON.stringify(redacted)),
    'application/json'
  )
  const recorded = await recordReread(mail, {
    readFileId,
    sha256: createHash('sha256').update(redacted.ownText, 'utf8').digest('hex'),
    sizeBytes: Buffer.byteLength(redacted.ownText),
    riskFlags: redacted.unreadable ? ['unreadable'] : [],
    contentFindings: [...screening.contentFindings(redacted.ownText)].slice(0, 32),
  })
  if (!recorded) {
    await eraseStagedObjects(mail.organizationId, [readFileId])
    return 'gone'
  }
  if (mail.readFileId) await eraseStagedObjects(mail.organizationId, [mail.readFileId])
  publishProjectChanged(mail.organizationId, mail.projectId)
  if (mail.senderClass === 'verified_writer') await queueSenderFiling(mail)
  return 'read'
}

async function readAgain(mail: UnreadText, timeoutMs: number): Promise<MailRead | null> {
  try {
    const read = await readMail({ organizationId: mail.organizationId, fileId: mail.rawFileId }, timeoutMs)
    return isReaderFault(read) && !readerHadItsDay(mail) ? null : read
  } catch (error) {
    if (error instanceof MailReadRefusedError) return unreadableRead('failed')
    console.warn(`[inbound-mail] the reader did not answer for mail ${mail.id} again; its text waits unread`)
    return null
  }
}

const readerHadItsDay = (mail: UnreadText): boolean => mail.readerFaultAt.getTime() - mail.receivedAt.getTime() >= READER_FAULT_FINAL_AFTER_MS
