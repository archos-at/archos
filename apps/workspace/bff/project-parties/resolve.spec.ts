import { describe, expect, it } from 'vitest'
import {
  counterpartOfThread,
  filedSenderAddress,
  filedWriterAddress,
  partyAddressOf,
  partyOfSender,
  threadPartyName,
  type FiledMailSender,
  type PartyBook,
  type ThreadMail,
} from './resolve'

const BOOK: PartyBook = {
  parties: [
    { id: 'buero', name: 'Hartmann Architekten', role: { key: 'internal' } },
    { id: 'statik', name: 'IB Keller', role: { key: 'structural' } },
    { id: 'bauherr', name: 'Familie Wagner', role: { key: 'client' } },
    { id: 'behoerde', name: 'LRA Musterkreis – Bauaufsicht', role: { key: 'authority' } },
    { id: 'licht', name: 'Licht & Raum', role: { id: 'role-licht', label: 'Lichtplanung' } },
  ],
  rules: [
    { partyId: 'buero', kind: 'domain', value: 'hartmann-architekten.example' },
    { partyId: 'statik', kind: 'address', value: 't.keller@ib-keller.example' },
    { partyId: 'bauherr', kind: 'address', value: 'w.wagner@gmx.de' },
    { partyId: 'behoerde', kind: 'domain', value: 'lra-musterkreis.example' },
  ],
}

const mail = (senderAddress: string | null, sentAt: string, recipients: string[] = [], fromOffice = false): ThreadMail => ({
  senderAddress,
  fromOffice,
  recipients,
  sentAt: new Date(sentAt),
})

describe('partyOfSender', () => {
  it('finds the exact address first, whatever its case', () => {
    expect(partyOfSender(' T.Keller@IB-Keller.example ', BOOK)).toMatchObject({ kind: 'party', party: { id: 'statik' }, via: 'address' })
  })

  it('takes a domain rule for every sender of that domain', () => {
    expect(partyOfSender('f.meyer@lra-musterkreis.example', BOOK)).toMatchObject({ kind: 'party', party: { id: 'behoerde' }, via: 'domain' })
  })

  it('takes a colleague of a known address when only one party writes from that domain in the project', () => {
    expect(partyOfSender('s.braun@ib-keller.example', BOOK)).toMatchObject({ kind: 'party', party: { id: 'statik' }, via: 'project_domain' })
  })

  it('never goes by a public mail domain: another gmx.de sender is asked about, with no domain to offer', () => {
    expect(partyOfSender('m.ernst@gmx.de', BOOK)).toEqual({ kind: 'unknown', address: 'm.ernst@gmx.de', ruleDomain: null })
  })

  it('asks about a sender of a domain two parties write from, and offers the domain', () => {
    const shared: PartyBook = {
      parties: BOOK.parties,
      rules: [
        { partyId: 'statik', kind: 'address', value: 'a@buero-gemeinsam.example' },
        { partyId: 'licht', kind: 'address', value: 'b@buero-gemeinsam.example' },
      ],
    }
    expect(partyOfSender('c@buero-gemeinsam.example', shared)).toEqual({ kind: 'unknown', address: 'c@buero-gemeinsam.example', ruleDomain: 'buero-gemeinsam.example' })
  })

  it('has nothing to say about a mail without an address', () => {
    expect(partyOfSender(null, BOOK)).toEqual({ kind: 'none' })
    expect(partyOfSender('kein-at', BOOK)).toEqual({ kind: 'none' })
  })
})

describe('counterpartOfThread', () => {
  it('is the first outside sender, past the office’s own mail', () => {
    const mails = [mail('t.keller@ib-keller.example', '2026-10-15T08:00:00Z'), mail('a.hartmann@hartmann-architekten.example', '2026-10-14T08:00:00Z')]
    expect(counterpartOfThread(mails, BOOK)?.id).toBe('statik')
  })

  it('falls back to who the office wrote to when only the office wrote', () => {
    const mails = [mail('a.hartmann@hartmann-architekten.example', '2026-10-14T08:00:00Z', ['a.schulz@lra-musterkreis.example'])]
    expect(counterpartOfThread(mails, BOOK)?.id).toBe('behoerde')
  })

  it('knows the office’s own mail without a party for the office', () => {
    const mails = [mail('m.huber@buero.example', '2026-10-14T08:00:00Z', ['a.schulz@lra-musterkreis.example'], true)]
    expect(counterpartOfThread(mails, BOOK)?.id).toBe('behoerde')
  })

  it('never takes somebody copied in for the unknown sender who wrote', () => {
    const wrote = mail('x@unbekannt.example', '2026-10-14T08:00:00Z', ['a.schulz@lra-musterkreis.example'])
    const answered = mail('a.hartmann@hartmann-architekten.example', '2026-10-15T08:00:00Z', ['a.schulz@lra-musterkreis.example'], true)
    expect(counterpartOfThread([wrote], BOOK)).toBeNull()
    expect(counterpartOfThread([wrote, answered], BOOK)).toBeNull()
  })

  it('is none while nobody outside is known', () => {
    expect(counterpartOfThread([mail('x@unbekannt.example', '2026-10-14T08:00:00Z')], BOOK)).toBeNull()
  })
})

describe('threadPartyName', () => {
  const mails = [mail('t.keller@ib-keller.example', '2026-10-14T22:30:00Z'), mail('t.keller@ib-keller.example', '2026-10-20T08:00:00Z')]

  it('names the counterpart’s role, the office’s day of the first mail and the matter', () => {
    expect(threadPartyName({ mails, matter: 'Träger DG Lastannahme', locale: 'de', timeZone: 'Europe/Berlin' }, BOOK)).toBe(
      'Statik – 15.10.2026 – Träger DG Lastannahme',
    )
    expect(threadPartyName({ mails, matter: 'Träger DG Lastannahme', locale: 'en', timeZone: 'UTC' }, BOOK)).toBe(
      'Structure – 2026-10-14 – Träger DG Lastannahme',
    )
  })

  it('names the party itself when two parties share its role', () => {
    const two: PartyBook = { ...BOOK, parties: [...BOOK.parties, { id: 'statik-2', name: 'Statik Süd', role: { key: 'structural' } }] }
    expect(threadPartyName({ mails, matter: 'Träger DG', locale: 'de', timeZone: 'Europe/Berlin' }, two)).toBe('IB Keller – 15.10.2026 – Träger DG')
  })

  it('names a role the office added by its own words', () => {
    const licht: PartyBook = { ...BOOK, rules: [...BOOK.rules, { partyId: 'licht', kind: 'address', value: 'l@licht-raum.example' }] }
    const lit = [mail('l@licht-raum.example', '2026-11-02T09:00:00Z')]
    expect(threadPartyName({ mails: lit, matter: 'Leuchten EG', locale: 'de', timeZone: 'Europe/Berlin' }, licht)).toBe('Lichtplanung – 02.11.2026 – Leuchten EG')
  })

  it('gives no name without a counterpart', () => {
    expect(threadPartyName({ mails: [mail('x@unbekannt.example', '2026-10-14T08:00:00Z')], matter: 'Träger', locale: 'de', timeZone: 'UTC' }, BOOK)).toBeNull()
  })
})

describe('whose party a filed e-mail shows', () => {
  const filed: FiledMailSender = { senderTrust: 'external_verified', senderAddress: 't.keller@ib-keller.example', authorAddress: null, authorName: null }
  const forwarded = { authorAddress: 'a.schulz@lra-musterkreis.example', authorName: 'A. Schulz' }

  it('is the writer’s, when the address is verified or came with the office’s own archive', () => {
    expect(filedWriterAddress(filed)).toBe('t.keller@ib-keller.example')
    expect(filedWriterAddress({ ...filed, senderTrust: 'member_verified', senderAddress: 'm.huber@buero.example' })).toBe('m.huber@buero.example')
    expect(filedWriterAddress({ ...filed, senderTrust: 'not_checked' })).toBe('t.keller@ib-keller.example')
  })

  it('is the original writer’s, when a verified colleague passes the mail on', () => {
    const mail: FiledMailSender = { ...filed, ...forwarded, senderTrust: 'member_verified', senderAddress: 'm.huber@buero.example' }
    expect(filedWriterAddress(mail)).toBe('a.schulz@lra-musterkreis.example')
    expect(filedSenderAddress(mail)).toBe('a.schulz@lra-musterkreis.example')
    expect(filedWriterAddress({ ...mail, authorAddress: null })).toBeNull()
  })

  it('is nobody’s under the name an outsider’s forward claims, while the outsider stays the thread’s sender', () => {
    expect(filedWriterAddress({ ...filed, ...forwarded })).toBeNull()
    expect(filedSenderAddress({ ...filed, ...forwarded })).toBe('t.keller@ib-keller.example')
  })

  it('is nobody’s for a claimed From nobody could check', () => {
    for (const senderTrust of ['external_unverified', 'member_unverified'] as const) {
      expect(filedWriterAddress({ ...filed, ...forwarded, senderTrust })).toBeNull()
      expect(filedSenderAddress({ ...filed, ...forwarded, senderTrust })).toBeNull()
    }
  })
})

describe('partyAddressOf: whose address a held mail is asked about', () => {
  const held = { senderAddress: 'statik@ib-keller.example', originalAuthorAddress: null, originalAuthorName: null, subject: 'WG: Träger DG' }
  const passedOn = { ...held, senderClass: 'verified_writer', senderAddress: 'pl@hartmann.example', originalAuthorAddress: 's.braun@ib-keller.example' }
  it('takes a verified outside sender', () => {
    expect(partyAddressOf({ ...held, senderClass: 'external', senderTrust: 'external_verified' })).toBe('statik@ib-keller.example')
  })
  it('names no party for a sender whose From is only claimed, so a spoofed address borrows no party and becomes no rule', () => {
    expect(partyAddressOf({ ...held, senderClass: 'external', senderTrust: 'external_unverified' })).toBeNull()
  })
  it('takes the forwarded original’s writer for a colleague’s forward', () => {
    expect(
      partyAddressOf({ ...passedOn, senderTrust: 'member_verified' }),
    ).toBe('s.braun@ib-keller.example')
  })
  it('asks nothing about a colleague’s own reply, whoever it quotes', () => {
    expect(partyAddressOf({ ...passedOn, senderTrust: 'member_verified', subject: 'AW: Träger DG' })).toBeNull()
  })
  it('lends no party through a forward from a colleague whose own address is not verified', () => {
    expect(
      partyAddressOf({ ...passedOn, senderTrust: 'member_unverified' }),
    ).toBeNull()
  })
})
