import { SUBJECT_GATEWAY, SUBJECT_LEADER, SUBJECT_TRAILER } from '@/lib/mail-thread/mail-threading'

const FORWARD_LEADER = /^(?:wg|fw|fwd|wtr|tr|vl|enc|pd|doorst|rv|ynt)(?:\[\d+\]|\(\d+\))?\s*[:：]/iu

export function displaySubject(subject: string | null | undefined): string | null {
  let current = (subject ?? '').replace(/\s+/gu, ' ').trim()
  for (let previous = ''; previous !== current; ) {
    previous = current
    current = current.replace(SUBJECT_TRAILER, '').replace(SUBJECT_LEADER, '').replace(SUBJECT_GATEWAY, '').trim()
  }
  return current === '' ? null : current
}

export function isForwardSubject(subject: string | null | undefined): boolean {
  let current = (subject ?? '').trim()
  for (let previous = ''; previous !== current; ) {
    if (FORWARD_LEADER.test(current)) return true
    previous = current
    current = current.replace(SUBJECT_LEADER, '').replace(SUBJECT_GATEWAY, '').trim()
  }
  return false
}

export interface ForwardedMail {
  subject: string | null
  originalAuthorName: string | null
  originalAuthorAddress: string | null
}

/** The person a forward passes on. A reply quotes people too, so only a forward's subject makes them its author. */
export function forwardedAuthor(mail: ForwardedMail): { name: string | null; address: string | null } | null {
  if (!isForwardSubject(mail.subject) || !(mail.originalAuthorName || mail.originalAuthorAddress)) return null
  return { name: mail.originalAuthorName, address: mail.originalAuthorAddress }
}

const AFTER_NAME = /^\s*[–—\-:|·/]\s*/u

export function subjectWithinThread(subject: string | null, threadName: string): string | null {
  const name = threadName.trim()
  if (subject === null || name === '' || !subject.toLocaleLowerCase('de').startsWith(name.toLocaleLowerCase('de'))) return subject
  const rest = subject.slice(name.length)
  if (!AFTER_NAME.test(rest)) return subject
  const remainder = rest.replace(AFTER_NAME, '').trim()
  return remainder === '' ? subject : remainder
}
