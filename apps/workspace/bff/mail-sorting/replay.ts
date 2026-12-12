import { byFilingOrder } from '@/lib/inbound-mail/thread-groups'
import type { GoldMail, GoldSet } from './gold-set'

export const TOP_K = 3

export type PartyGuess = { kind: 'automatic'; party: string } | { kind: 'ask' }

export interface PartyAssigner {
  readonly name: string
  assign(mail: GoldMail): PartyGuess
  learn(mail: GoldMail, party: string): void
}

export interface TopicGuess {
  ranked: readonly string[]
  proposesNew: boolean
}

export interface TopicAssigner {
  readonly name: string
  suggest(mail: GoldMail, known: ReadonlySet<string>): TopicGuess
  learn(mail: GoldMail, topics: readonly string[]): void
}

export interface PartyScore {
  assigner: string
  mails: number
  automatic: number
  automaticCorrect: number
  asked: number
  precision: number | null
  coverage: number
  wrong: Array<{ mailId: string; guessed: string; gold: string }>
}

export interface TopicScore {
  assigner: string
  mails: number
  knownTopicMails: number
  top1: number | null
  top3: number | null
  proposedNew: number
  proposedNewShare: number
  goldNew: number
  goldNewShare: number
  duplicates: number
  duplicateRate: number | null
  missedNew: number
}

export interface ReplayReport {
  project: string
  synthetic: boolean
  mails: number
  parties: PartyScore[]
  topics: TopicScore[]
}

export function inSendOrder(mails: readonly GoldMail[]): GoldMail[] {
  return [...mails].sort((a, b) =>
    byFilingOrder(
      { id: a.id, sentAt: a.sentAt, receivedAt: a.receivedAt ?? a.sentAt },
      { id: b.id, sentAt: b.sentAt, receivedAt: b.receivedAt ?? b.sentAt },
    ),
  )
}

const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole)

export function replayParties(set: GoldSet, assigner: PartyAssigner): PartyScore {
  let automatic = 0
  let automaticCorrect = 0
  let asked = 0
  const wrong: PartyScore['wrong'] = []
  for (const mail of inSendOrder(set.mails)) {
    const guess = assigner.assign(mail)
    if (guess.kind === 'ask') asked += 1
    else {
      automatic += 1
      if (guess.party === mail.gold.party) automaticCorrect += 1
      else wrong.push({ mailId: mail.id, guessed: guess.party, gold: mail.gold.party })
    }
    assigner.learn(mail, mail.gold.party)
  }
  return {
    assigner: assigner.name,
    mails: set.mails.length,
    automatic,
    automaticCorrect,
    asked,
    precision: ratio(automaticCorrect, automatic),
    coverage: automatic / set.mails.length,
    wrong,
  }
}

export function replayTopics(set: GoldSet, assigner: TopicAssigner): TopicScore {
  const known = new Set<string>()
  let knownTopicMails = 0
  let hit1 = 0
  let hit3 = 0
  let proposedNew = 0
  let goldNew = 0
  let duplicates = 0
  let missedNew = 0
  for (const mail of inSendOrder(set.mails)) {
    const guess = assigner.suggest(mail, known)
    const knownGold = mail.gold.topics.filter((topic) => known.has(topic))
    const bringsNew = knownGold.length < mail.gold.topics.length
    if (bringsNew) goldNew += 1
    if (guess.proposesNew) proposedNew += 1
    if (guess.proposesNew && !bringsNew) duplicates += 1
    if (bringsNew && !guess.proposesNew) missedNew += 1
    if (knownGold.length > 0) {
      knownTopicMails += 1
      const ranked = guess.ranked.filter((topic) => known.has(topic))
      if (ranked.slice(0, 1).some((topic) => knownGold.includes(topic))) hit1 += 1
      if (ranked.slice(0, TOP_K).some((topic) => knownGold.includes(topic))) hit3 += 1
    }
    assigner.learn(mail, mail.gold.topics)
    for (const topic of mail.gold.topics) known.add(topic)
  }
  const mails = set.mails.length
  return {
    assigner: assigner.name,
    mails,
    knownTopicMails,
    top1: ratio(hit1, knownTopicMails),
    top3: ratio(hit3, knownTopicMails),
    proposedNew,
    proposedNewShare: proposedNew / mails,
    goldNew,
    goldNewShare: goldNew / mails,
    duplicates,
    duplicateRate: ratio(duplicates, proposedNew),
    missedNew,
  }
}

export function replay(
  set: GoldSet,
  assigners: { parties: ReadonlyArray<() => PartyAssigner>; topics: ReadonlyArray<() => TopicAssigner> },
): ReplayReport {
  return {
    project: set.project,
    synthetic: set.synthetic,
    mails: set.mails.length,
    parties: assigners.parties.map((make) => replayParties(set, make())),
    topics: assigners.topics.map((make) => replayTopics(set, make())),
  }
}
