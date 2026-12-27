// @vitest-environment node
import { describe, expect, it } from 'vitest'
import lindenstrasse from './__fixtures__/lindenstrasse.gold.json'
import { byExactAddress, bySenderDomain, bySubject, byMailThread } from './baselines'
import { GoldSetError, parseGoldSet, type GoldMail, type GoldSet } from './gold-set'
import { inSendOrder, replay, replayParties, replayTopics, type TopicAssigner } from './replay'

const set = parseGoldSet(lindenstrasse)

function tinySet(mails: Array<Partial<GoldMail> & Pick<GoldMail, 'id' | 'sentAt' | 'gold'>>): GoldSet {
  return parseGoldSet({
    format: 'mail-sorting-gold/1',
    project: 'Test',
    synthetic: true,
    officeDomains: ['buero.example'],
    labelledBy: 'test',
    parties: [{ key: 'statik', name: 'Statik', role: 'Tragwerksplanung' }],
    topics: [
      { key: 'a', name: 'A', definition: 'A.' },
      { key: 'b', name: 'B', definition: 'B.' },
    ],
    mails: mails.map((mail) => ({ from: 'x@statik.example', subject: mail.id, messageId: `<${mail.id}@statik.example>`, ...mail })),
  })
}

const always = (ranked: string[], proposesNew: boolean): TopicAssigner => ({
  name: 'fixed',
  suggest: () => ({ ranked, proposesNew }),
  learn: () => undefined,
})

describe('the gold set', () => {
  it('reads the synthetic Lindenstraße project', () => {
    expect(set.mails).toHaveLength(24)
    expect(set.synthetic).toBe(true)
    expect(new Set(set.mails.map((mail) => mail.gold.party))).toEqual(new Set(set.parties.map((party) => party.key)))
  })

  it('refuses a mail labelled with a party or topic the set does not list', () => {
    const raw = structuredClone(lindenstrasse)
    raw.mails[0].gold.party = 'nachbar'
    raw.mails[1].gold.topics = ['dach']
    expect(() => parseGoldSet(raw)).toThrow(GoldSetError)
    expect(() => parseGoldSet(raw)).toThrow(/m01 names the unknown party nachbar.*m02 names the unknown topic dach/u)
  })

  it('refuses a mail without a topic', () => {
    const raw = structuredClone(lindenstrasse)
    raw.mails[0].gold.topics = []
    expect(() => parseGoldSet(raw)).toThrow(/mails\.0\.gold\.topics/u)
  })
})

describe('the replay', () => {
  it('plays the mails in the order they were sent, not the order of the file', () => {
    const tiny = tinySet([
      { id: 'late', sentAt: '2026-10-02T09:00:00+02:00', gold: { party: 'statik', topics: ['a'] } },
      { id: 'early', sentAt: '2026-10-01T09:00:00+02:00', gold: { party: 'statik', topics: ['a'] } },
    ])
    expect(inSendOrder(tiny.mails).map((mail) => mail.id)).toEqual(['early', 'late'])
    const seen: string[] = []
    replayTopics(tiny, { ...always([], true), suggest: (mail) => (seen.push(mail.id), { ranked: [], proposesNew: true }) })
    expect(seen).toEqual(['early', 'late'])
  })

  it('counts a new topic proposed for a mail whose topic already exists as a duplicate', () => {
    const tiny = tinySet([
      { id: 'm1', sentAt: '2026-10-01T09:00:00+02:00', gold: { party: 'statik', topics: ['a'] } },
      { id: 'm2', sentAt: '2026-10-02T09:00:00+02:00', gold: { party: 'statik', topics: ['a'] } },
      { id: 'm3', sentAt: '2026-10-03T09:00:00+02:00', gold: { party: 'statik', topics: ['b'] } },
    ])
    expect(replayTopics(tiny, always([], true))).toMatchObject({
      knownTopicMails: 1,
      top1: 0,
      proposedNew: 3,
      goldNew: 2,
      duplicates: 1,
      missedNew: 0,
    })
    expect(replayTopics(tiny, always(['b', 'x', 'a'], false))).toMatchObject({ top1: 0, top3: 1, missedNew: 2, duplicates: 0 })
  })

  it('never scores a suggestion of a topic the project did not know yet', () => {
    const tiny = tinySet([
      { id: 'm1', sentAt: '2026-10-01T09:00:00+02:00', gold: { party: 'statik', topics: ['a'] } },
      { id: 'm2', sentAt: '2026-10-02T09:00:00+02:00', gold: { party: 'statik', topics: ['a', 'b'] } },
    ])
    expect(replayTopics(tiny, always(['b'], false))).toMatchObject({ knownTopicMails: 1, top1: 0, top3: 0 })
  })
})

describe('the baselines on the Lindenstraße project', () => {
  it('assigns by exact address without error, but asks for every new address', () => {
    expect(replayParties(set, byExactAddress())).toMatchObject({ automatic: 13, automaticCorrect: 13, asked: 11, precision: 1 })
  })

  it('assigns more by sender domain, and errs where two parties share a public mail domain', () => {
    const score = replayParties(set, bySenderDomain())
    expect(score).toMatchObject({ automatic: 17, automaticCorrect: 15, asked: 7 })
    expect(score.wrong).toEqual([
      { mailId: 'm09', guessed: 'bauherr', gold: 'brandschutz' },
      { mailId: 'm12', guessed: 'brandschutz', gold: 'bauherr' },
    ])
  })

  it('finds a known topic only through the mail thread, and opens a duplicate for every new mail thread on it', () => {
    const score = replayTopics(set, byMailThread())
    expect(score).toMatchObject({
      knownTopicMails: 17,
      proposedNew: 11,
      goldNew: 7,
      duplicates: 5,
      missedNew: 1,
    })
    expect(score.top1).toBeCloseTo(9 / 17)
    expect(score.top3).toBeCloseTo(11 / 17)
  })

  it('does no better by subject on this project', () => {
    const { assigner: _mailThread, ...mailThread } = replayTopics(set, byMailThread())
    const { assigner: _subject, ...subject } = replayTopics(set, bySubject())
    expect(subject).toEqual(mailThread)
  })

  it('reports every assigner it was given', () => {
    const report = replay(set, { parties: [byExactAddress, bySenderDomain], topics: [byMailThread, bySubject] })
    expect(report.parties.map((score) => score.assigner)).toEqual(['exact-address', 'sender-domain'])
    expect(report.topics.map((score) => score.assigner)).toEqual(['mail-thread', 'subject'])
    expect(report).toMatchObject({ mails: 24, synthetic: true })
  })
})
