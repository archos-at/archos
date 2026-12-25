import type { TopicAgreementRow } from '@/lib/db/schema/project-topics'
import type { AgreementMailView, AgreementPersonView, TopicAgreementsView, TopicAgreementView } from './project-topics-wire'

export interface AgreementSource {
  agreement: TopicAgreementRow
  mail: AgreementMailView
}

export const removedMail = (row: TopicAgreementRow): AgreementMailView => ({
  removed: true,
  heading: row.mailHeading,
  sender: row.mailSender,
  sentAt: row.mailSentAt.toISOString(),
})

type NameOf = (userId: string) => string | null

const person = (userId: string | null, at: Date | null, nameOf: NameOf): AgreementPersonView | null =>
  userId && at ? { userId, name: nameOf(userId), at: at.toISOString() } : null

const statusOf = (row: TopicAgreementRow): TopicAgreementView['status'] =>
  row.revokedAt ? 'revoked' : row.confirmedAt ? 'agreed' : 'proposed'

const newerMail = (a: AgreementSource, b: AgreementSource): number =>
  b.mail.sentAt.localeCompare(a.mail.sentAt) || (b.agreement.confirmedAt?.getTime() ?? 0) - (a.agreement.confirmedAt?.getTime() ?? 0)

export function agreementsView(sources: readonly AgreementSource[], nameOf: NameOf, canRevokeAgreed: boolean): TopicAgreementsView {
  const ordered = [...sources].sort(newerMail)
  const current = ordered.find((source) => statusOf(source.agreement) === 'agreed') ?? null
  const view = (source: AgreementSource): TopicAgreementView => {
    const row = source.agreement
    const status = statusOf(row)
    const revoked = person(row.revokedBy, row.revokedAt, nameOf)
    return {
      id: row.id,
      quote: row.quote,
      status,
      superseded: status === 'agreed' && source !== current,
      mail: source.mail,
      marked: person(row.markedBy, row.markedAt, nameOf) ?? { userId: row.markedBy, name: null, at: row.markedAt.toISOString() },
      confirmed: person(row.confirmedBy, row.confirmedAt, nameOf),
      revoked: revoked ? { ...revoked, reason: row.revokeReason } : null,
    }
  }
  const all = ordered.map(view)
  return { current: current ? (all[ordered.indexOf(current)] ?? null) : null, all, canRevokeAgreed }
}
