import type { Locale } from '@/i18n/config'
import { isPublicMailDomain } from '@/lib/mail-thread/public-mail-domains'
import { domainOf } from '@/lib/mail-thread/mail-threading'
import { roleWords, type PartyAddressKind, type PartyRole } from './party-vocabulary'

export interface BookParty {
  id: string
  name: string
  role: PartyRole
}

export interface BookRule {
  partyId: string
  kind: PartyAddressKind
  value: string
}

export interface PartyBook {
  parties: readonly BookParty[]
  rules: readonly BookRule[]
}

export const EMPTY_PARTY_BOOK: PartyBook = { parties: [], rules: [] }

export interface HeldMailSender {
  senderClass: string | null
  senderTrust: string | null
  senderAddress: string | null
  originalAuthorAddress: string | null
}

export function partyAddressOf(mail: HeldMailSender): string | null {
  if (mail.senderClass === 'external') return mail.senderTrust === 'external_verified' ? mail.senderAddress : null
  return mail.senderTrust === 'member_verified' ? mail.originalAuthorAddress : null
}

const UNVERIFIED_TRUST: ReadonlySet<string> = new Set(['external_unverified', 'member_unverified'])

export const lendsParty = (senderTrust: string | null): boolean => !UNVERIFIED_TRUST.has(senderTrust ?? '')

export type PartyMatchVia = 'address' | 'domain' | 'project_domain'

export type SenderParty =
  | { kind: 'party'; party: BookParty; via: PartyMatchVia }
  | { kind: 'unknown'; address: string; ruleDomain: string | null }
  | { kind: 'none' }

export function normalizedAddress(address: string | null | undefined): string | null {
  const value = (address ?? '').trim().toLowerCase()
  const at = value.lastIndexOf('@')
  return at > 0 && at < value.length - 1 ? value : null
}

export function ruleDomainOf(address: string): string | null {
  const domain = domainOf(address)
  return domain && !isPublicMailDomain(domain) ? domain : null
}

export function partyOfSender(address: string | null | undefined, book: PartyBook): SenderParty {
  const sender = normalizedAddress(address)
  if (!sender) return { kind: 'none' }
  const byId = new Map(book.parties.map((party) => [party.id, party]))
  const found = (partyId: string | undefined, via: PartyMatchVia): SenderParty | null => {
    const party = partyId ? byId.get(partyId) : undefined
    return party ? { kind: 'party', party, via } : null
  }
  const exact = found(book.rules.find((rule) => rule.kind === 'address' && rule.value === sender)?.partyId, 'address')
  if (exact) return exact
  const domain = ruleDomainOf(sender)
  if (!domain) return { kind: 'unknown', address: sender, ruleDomain: null }
  const byDomain = found(book.rules.find((rule) => rule.kind === 'domain' && rule.value === domain)?.partyId, 'domain')
  if (byDomain) return byDomain
  const known = new Set(
    book.rules.filter((rule) => rule.kind === 'address' && domainOf(rule.value) === domain).map((rule) => rule.partyId),
  )
  if (known.size === 1) return found([...known][0], 'project_domain') ?? { kind: 'unknown', address: sender, ruleDomain: domain }
  return { kind: 'unknown', address: sender, ruleDomain: domain }
}

export interface ThreadMail {
  senderAddress: string | null
  recipients: readonly string[]
  sentAt: Date
}

const outside = (resolved: SenderParty): BookParty | null =>
  resolved.kind === 'party' && !('key' in resolved.party.role && resolved.party.role.key === 'internal') ? resolved.party : null

export function counterpartOfThread(mails: readonly ThreadMail[], book: PartyBook): BookParty | null {
  const ordered = [...mails].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
  for (const mail of ordered) {
    const party = outside(partyOfSender(mail.senderAddress, book))
    if (party) return party
  }
  for (const mail of ordered) {
    for (const recipient of mail.recipients) {
      const party = outside(partyOfSender(recipient, book))
      if (party) return party
    }
  }
  return null
}

function counterpartWord(party: BookParty, book: PartyBook, locale: Locale): string {
  const short = roleWords(party.role, locale).short
  const sameRole = book.parties.filter((other) => roleWords(other.role, locale).short === short)
  return sameRole.length > 1 ? party.name : short
}

function dayOf(at: Date, locale: Locale, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((candidate) => candidate.type === type)?.value ?? ''
  return locale === 'de' ? `${part('day')}.${part('month')}.${part('year')}` : `${part('year')}-${part('month')}-${part('day')}`
}

export interface ThreadNameInput {
  mails: readonly ThreadMail[]
  matter: string
  locale: Locale
  timeZone: string
}

export function threadPartyName(input: ThreadNameInput, book: PartyBook): string | null {
  const counterpart = counterpartOfThread(input.mails, book)
  const first = input.mails.reduce<Date | null>((earliest, mail) => (earliest && earliest <= mail.sentAt ? earliest : mail.sentAt), null)
  const matter = input.matter.trim()
  if (!counterpart || !first || matter === '') return null
  return `${counterpartWord(counterpart, book, input.locale)} – ${dayOf(first, input.locale, input.timeZone)} – ${matter}`
}
