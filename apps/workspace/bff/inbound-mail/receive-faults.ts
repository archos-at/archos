import 'server-only'
import type { InboundMailRow } from '@/lib/db/schema/inbound-mail'
import { databaseUnavailableCode } from '@/lib/db/errors'
import { FilesRefusal, transportCode } from '@/lib/files/client'
import { filesUnreachable } from '@/lib/files/refusal'
import { loadOrganizationDirectoryStrict } from '@/lib/sharing/directory'
import { asciiLower } from './mail-domain'
import { MailReadRefusedError, readMail, unreadableRead, type MailRead } from './read-client'
import { claimsMemberName } from './sender-risk'

export const RECEIVE_DEPENDENCIES = ['directory', 'write_check', 'dkim_dns', 'reader', 'file_service', 'database'] as const
export type ReceiveDependency = (typeof RECEIVE_DEPENDENCIES)[number]

export class DependencyFaultError extends Error {
  constructor(
    readonly dependency: ReceiveDependency,
    cause?: unknown,
  ) {
    super(`the ${dependency} did not answer`, { cause })
    this.name = 'DependencyFaultError'
  }
}

const MINUTE = 60_000

export const RECEIVE_FAULT_WAITS_MS: readonly number[] = [1, 2, 4, 8, 16, 32, 60, 60, 60, 60, 60].map((minutes) => minutes * MINUTE)

export const RECEIVE_FAULT_BUDGET = RECEIVE_FAULT_WAITS_MS.length

export const DKIM_DNS_FAULT_WAITS_MS: readonly number[] = [2, 10].map((minutes) => minutes * MINUTE)

export const DKIM_DNS_FAULT_BUDGET = DKIM_DNS_FAULT_WAITS_MS.length

export interface FaultCounts {
  faults?: number
  dkimFaults?: number
}

export function nextFaultTry<T extends FaultCounts>(
  dependency: ReceiveDependency,
  payload: T,
  now: Date,
): { payload: T; notBefore: Date; budget: number } | null {
  const dkim = dependency === 'dkim_dns'
  const spent = (dkim ? payload.dkimFaults : payload.faults) ?? 0
  const wait = (dkim ? DKIM_DNS_FAULT_WAITS_MS : RECEIVE_FAULT_WAITS_MS)[spent]
  if (wait === undefined) return null
  const counts = dkim ? { dkimFaults: spent + 1 } : { faults: spent + 1 }
  return { payload: { ...payload, ...counts }, notBefore: new Date(now.getTime() + wait), budget: dkim ? DKIM_DNS_FAULT_BUDGET : RECEIVE_FAULT_BUDGET }
}

export function dependencyOf(error: unknown): ReceiveDependency | null {
  if (error instanceof DependencyFaultError) return error.dependency
  if (filesUnreachable(error)) return 'file_service'
  return databaseUnavailableCode(error) ? 'database' : null
}

export async function fromFileService<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!isFileServiceFault(error)) throw error
    throw new DependencyFaultError('file_service', error)
  }
}

export function isFileServiceFault(error: unknown): boolean {
  if (error instanceof FilesRefusal) return error.status >= 500 || error.status === 408 || error.status === 429
  return filesUnreachable(error) !== undefined || transportCode(error) !== undefined
}

export interface SenderIdentity {
  memberUserId: string | null
  claimsMemberName: boolean
  unchecked: boolean
}

export async function senderIdentityFor(
  organizationId: string,
  fromAddress: string | null,
  fromName: string | null,
  degraded: boolean,
): Promise<SenderIdentity> {
  if (!fromAddress) return { memberUserId: null, claimsMemberName: false, unchecked: false }
  let directory: Awaited<ReturnType<typeof loadOrganizationDirectoryStrict>>
  try {
    directory = await loadOrganizationDirectoryStrict(organizationId)
  } catch (error) {
    if (!degraded) throw new DependencyFaultError('directory', error)
    return { memberUserId: null, claimsMemberName: false, unchecked: true }
  }
  const wanted = asciiLower(fromAddress.trim())
  for (const person of directory.values()) {
    if (person.email && asciiLower(person.email.trim()) === wanted) {
      return { memberUserId: person.userId, claimsMemberName: false, unchecked: false }
    }
  }
  const names = [...directory.values()].map((person) => person.name)
  return { memberUserId: null, claimsMemberName: claimsMemberName(fromName, names), unchecked: false }
}

const READER_FAULT_REASONS: ReadonlySet<MailRead['unreadableReasons'][number]> = new Set(['timeout', 'failed'])

export async function readHeldText(
  mail: Pick<InboundMailRow, 'id' | 'organizationId' | 'rawFileId'>,
  degraded: boolean,
): Promise<{ read: MailRead; readerFault: boolean }> {
  try {
    const read = await readMail({ organizationId: mail.organizationId, fileId: mail.rawFileId as string })
    return { read, readerFault: read.unreadableReasons.some((reason) => READER_FAULT_REASONS.has(reason)) }
  } catch (error) {
    if (error instanceof MailReadRefusedError) {
      console.error(`[inbound-mail] the reader refused mail ${mail.id}; its text is held as unreadable`)
      return { read: unreadableRead('failed'), readerFault: false }
    }
    if (!degraded) throw new DependencyFaultError('reader', error)
    return { read: unreadableRead('failed'), readerFault: true }
  }
}
