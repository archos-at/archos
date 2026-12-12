import { baseSubject, domainOf, matchThread, normalizeMessageId, type ThreadCandidate } from '@/lib/mail-thread/mail-threading'
import type { GoldMail } from './gold-set'
import type { PartyAssigner, PartyGuess, TopicAssigner, TopicGuess } from './replay'

export function byExactAddress(): PartyAssigner {
  const known = new Map<string, string>()
  return {
    name: 'exact-address',
    assign: (mail) => guessFrom(known.get(mail.from)),
    learn: (mail, party) => void known.set(mail.from, party),
  }
}

export function bySenderDomain(): PartyAssigner {
  const known = new Map<string, string>()
  const domain = (mail: GoldMail) => domainOf(mail.from) ?? mail.from
  return {
    name: 'sender-domain',
    assign: (mail) => guessFrom(known.get(domain(mail))),
    learn: (mail, party) => void known.set(domain(mail), party),
  }
}

const guessFrom = (party: string | undefined): PartyGuess => (party === undefined ? { kind: 'ask' } : { kind: 'automatic', party })

interface MailThread {
  candidate: ThreadCandidate
  topics: string[]
}

export function byMailThread(): TopicAssigner {
  const mailThreads: MailThread[] = []
  const joined = new Map<string, MailThread>()
  const ids = (values: readonly string[]) => values.map(normalizeMessageId).filter((id): id is string => id !== null)
  const matchesOf = (mail: GoldMail) =>
    matchThread(
      {
        messageId: normalizeMessageId(mail.messageId),
        inReplyTo: ids(mail.inReplyTo),
        references: ids(mail.references),
        threadIndexGuid: null,
        baseSubject: baseSubject(mail.subject),
        participants: [mail.from, ...mail.to, ...mail.cc],
        sentAt: new Date(mail.sentAt),
      },
      mailThreads.map((thread) => thread.candidate),
    ).flatMap((match) => mailThreads.filter((thread) => thread.candidate.threadId === match.threadId))
  return {
    name: 'mail-thread',
    suggest: (mail) => {
      const matched = matchesOf(mail)
      const [strongest] = matched
      if (strongest) joined.set(mail.id, strongest)
      return { ranked: unique(matched.flatMap((thread) => thread.topics)), proposesNew: matched.length === 0 }
    },
    learn: (mail, topics) => {
      let thread = joined.get(mail.id)
      if (!thread) {
        thread = {
          candidate: {
            threadId: `mail-thread-${mailThreads.length + 1}`,
            baseSubject: baseSubject(mail.subject),
            threadIndexGuid: null,
            receivedIds: [],
            referencedIds: [],
            participants: [],
            lastEntryAt: null,
          },
          topics: [],
        }
        mailThreads.push(thread)
      }
      const candidate = thread.candidate
      thread.candidate = {
        ...candidate,
        receivedIds: [...candidate.receivedIds, ...ids([mail.messageId])],
        referencedIds: [...candidate.referencedIds, ...ids(mail.inReplyTo), ...ids(mail.references)],
        participants: unique([...candidate.participants, mail.from, ...mail.to, ...mail.cc]),
        lastEntryAt: new Date(mail.sentAt),
      }
      thread.topics = unique([...topics, ...thread.topics])
    },
  }
}

export function bySubject(): TopicAssigner {
  const known = new Map<string, string[]>()
  return {
    name: 'subject',
    suggest: (mail): TopicGuess => {
      const topics = known.get(baseSubject(mail.subject))
      return topics ? { ranked: topics, proposesNew: false } : { ranked: [], proposesNew: true }
    },
    learn: (mail, topics) => {
      const subject = baseSubject(mail.subject)
      known.set(subject, unique([...topics, ...(known.get(subject) ?? [])]))
    },
  }
}

export const BASELINE_PARTY_ASSIGNERS = [byExactAddress, bySenderDomain] as const
export const BASELINE_TOPIC_ASSIGNERS = [byMailThread, bySubject] as const

function unique(values: readonly string[]): string[] {
  return [...new Set(values)]
}
