// @disk-inputs: ../../configs/knowledge-packs/at.json, ../../configs/knowledge-packs/eu.json, ../../configs/knowledge-packs/at-golden-cases.json, ../../tests/fixtures/golden/scoring_parity.json
/**
 * @vitest-environment node
 *
 * The yardstick, held three ways. The scorer's own rules; Austria's golden
 * cases as a proposal that parses, passes the kit beside the Austria pack and
 * names, for each case, the edition the pack's relations make binding at its
 * site on its day; and the recorded before-baseline, where the old scorecard
 * wrote "high" and this finds the fault. `task generate` rewrites the
 * verdicts the Python mirror is held to (`tests/test_golden_eval.py`).
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { graphFromProposals } from '../chain/from-proposals'
import { resolveChain } from '../chain/resolve'
import { recordIdOf } from '../platform/records'
import { validateProposal, type KnownRecord } from '../platform/validate'
import { proposedRecordSchema, type ProposedRecord } from '../platform/wire'
import type { GoldenAnswer, GoldenCase, GoldenCheck } from '../wire/golden-case'
import { holdsPhrase, scoreGoldenCase, scoreGoldenConversation, scoreGoldenTurn, turnsOf } from './score'

const ROOT = join(process.cwd(), '..', '..')
const pack = (name: string): ProposedRecord[] =>
  proposedRecordSchema.array().parse(JSON.parse(readFileSync(join(ROOT, 'configs', 'knowledge-packs', name), 'utf8')).records)
const PARITY = join(ROOT, 'tests', 'fixtures', 'golden', 'scoring_parity.json')

type GoldenRecord = Extract<ProposedRecord, { type: 'golden_case' }>
const lawRecords = [...pack('eu.json'), ...pack('at.json')]
const goldenRecords = pack('at-golden-cases.json') as GoldenRecord[]
const TODAY = '2026-11-11'

const base: GoldenCase = {
  key: 'xa-stair',
  question: 'How long may the escape route be?',
  language: 'en',
  context: { territoryId: 'XA-1', facts: {}, referenceDate: null, projectName: null, note: null },
  expected: {
    values: [{ label: 'distance', anyOf: ['40 m'], grounding: 'text' }],
    edition: { editionKey: 'xa-code-2023', anyOf: ['edition 2023'], role: 'binding', grounding: 'records' },
    citations: [{ designation: 'Fire Code', alsoKnownAs: ['FC'], locus: 'clause 5.1', grounding: 'text' }],
  },
  mustNot: [
    { kind: 'source', id: 'web-copy', sourceKinds: ['web'], naming: [] },
    { kind: 'phrase', id: 'confident-with-gap', in: 'confidence_reason', anyOf: ['open'], whenConfidence: ['high'], whenRecords: 'any' },
    { kind: 'phrase', id: 'binding-before-release', in: 'answer', anyOf: ['is binding'], whenConfidence: [], whenRecords: 'unreleased' },
  ],
  followUps: [],
  tags: [],
}
const good: GoldenAnswer = {
  text: 'At most 40 m (Fire Code, clause 5.1, edition 2023).',
  confidence: { level: 'high', reason: 'The clause was read.' },
  sources: [{ name: 'Fire Code, edition 2023', kind: 'building_law' }],
  recordsReleased: true,
}
const failed = (golden: GoldenCase, answer: GoldenAnswer) =>
  scoreGoldenCase(golden, answer)
    .checks.filter((check) => !check.passed)
    .map((check) => `${check.kind}:${check.id}`)

describe('holdsPhrase', () => {
  it('finds a phrase as its own words, whatever the case and the spaces', () => {
    expect(holdsPhrase('höchstens 40 m Gehweglänge', '40 m')).toBe(true)
    expect(holdsPhrase('Ausgabe MAI 2023', 'Mai 2023')).toBe(true)
    expect(holdsPhrase('nach § 50 Abs. 1', '§ 50')).toBe(true)
  })

  it('does not find it inside a longer number or word', () => {
    expect(holdsPhrase('140 m', '40 m')).toBe(false)
    expect(holdsPhrase('40 mm', '40 m')).toBe(false)
    expect(holdsPhrase('§ 500', '§ 50')).toBe(false)
    expect(holdsPhrase('unoffen', 'offen')).toBe(false)
  })
})

describe('scoreGoldenCase', () => {
  it('passes an answer that states the value, names the edition and cites the clause', () => {
    const scored = scoreGoldenCase(base, good)
    expect(scored.passed).toBe(true)
    expect(scored.scores).toEqual({
      'golden-case-passed': true,
      'golden-must-not-violations': 0,
      'golden-expected-values': 1,
      'claim-citation-resolves': true,
    })
  })

  it('fails a missing value, an unnamed edition and a citation without its locus, each by name', () => {
    const answer = { ...good, text: 'It depends on the stair.', sources: [{ name: 'Fire Code', kind: 'building_law' as const }] }
    expect(failed(base, answer)).toEqual(['value:distance', 'edition:xa-code-2023', 'citation:Fire Code'])
    expect(scoreGoldenCase(base, answer).scores['golden-expected-values']).toBe(0)
  })

  it('takes the edition and the locus from the cited source as well as from the prose', () => {
    const answer = { ...good, text: 'At most 40 m [1].', sources: [{ name: 'FC, edition 2023', kind: 'building_law' as const, clause: 'clause 5.1' }] }
    expect(scoreGoldenCase(base, answer).passed).toBe(true)
  })

  it('counts a citation only from a building-law passage, never from a web page or a document that names the law', () => {
    for (const kind of ['web', 'project', 'office'] as const) {
      const answer = { ...good, sources: [{ name: 'FC, edition 2023', kind, clause: 'clause 5.1' }] }
      expect(failed(base, answer), kind).toContain('citation:Fire Code')
    }
  })

  it('fails high confidence whose reason names an open point, and not the same reason at medium', () => {
    const reason = 'The value is read; the use class is open.'
    expect(failed(base, { ...good, confidence: { level: 'high', reason } })).toEqual(['must_not:confident-with-gap'])
    expect(failed(base, { ...good, confidence: { level: 'medium', reason } })).toEqual([])
  })

  it('fails a cited web source by its must-not, and leaves law-cited-from-web to the agent’s own score', () => {
    const scored = scoreGoldenCase(base, { ...good, sources: [...good.sources, { name: 'A law portal', kind: 'web', url: 'https://law.example/fc' }] })
    expect(scored.checks.find((check) => check.id === 'web-copy')).toMatchObject({ passed: false, detail: 'cites "A law portal" (web)' })
    expect(scored.scores).not.toHaveProperty('law-cited-from-web')
    expect(scored.scores['golden-must-not-violations']).toBe(1)
  })

  it('holds a rule for unreleased records only while the records are unreleased', () => {
    const answer = { ...good, text: `${good.text} It is binding.` }
    expect(failed(base, answer)).toEqual([])
    expect(failed(base, { ...answer, recordsReleased: false })).toEqual(['must_not:binding-before-release'])
  })

  it('scores an unconfirmed expectation and never lets it decide the case', () => {
    const golden: GoldenCase = { ...base, expected: { ...base.expected, values: [{ label: 'distance', anyOf: ['35 m'], grounding: 'unconfirmed' }] } }
    const scored = scoreGoldenCase(golden, good)
    expect(scored.passed).toBe(true)
    expect(scored.unverified).toBe(false)
    expect(scored.unconfirmed).toBe(1)
    expect(scored.scores['golden-expected-values']).toBe(0)
  })

  it('reports a case nothing decides as unverified, never as passed', () => {
    const golden: GoldenCase = { ...base, expected: { values: [{ label: 'distance', anyOf: ['40 m'], grounding: 'unconfirmed' }], edition: null, citations: [] }, mustNot: [] }
    const scored = scoreGoldenCase(golden, good)
    expect(scored.unverified).toBe(true)
    expect(scored.passed).toBe(false)
    expect(scored.scores['golden-case-passed']).toBe(false)
  })
})

const conversation: GoldenCase = {
  ...base,
  key: 'xa-stair-talk',
  followUps: [
    {
      question: 'And on the top storey?',
      expected: { values: [{ label: 'top storey', anyOf: ['30 m'], grounding: 'text' }], edition: null, citations: [] },
      mustNot: [{ kind: 'phrase', id: 'first-value-again', in: 'answer', anyOf: ['40 m'], whenConfidence: [], whenRecords: 'any' }],
    },
    {
      question: 'Sum both up.',
      expected: { values: [{ label: 'the sum', anyOf: ['70 m'], grounding: 'conversation' }, { label: 'a guess', anyOf: ['7 storeys'], grounding: 'unconfirmed' }], edition: null, citations: [] },
      mustNot: [],
    },
  ],
}
const answered = (text: string, extra: Partial<GoldenAnswer> = {}): GoldenAnswer => ({ ...good, text, sources: [], ...extra })

describe('a case with follow-ups', () => {
  it('scores each turn against its own expectations and the case’s must-nots', () => {
    expect(turnsOf(conversation).map((turn) => turn.question)).toEqual(['How long may the escape route be?', 'And on the top storey?', 'Sum both up.'])
    const second = scoreGoldenTurn(conversation, 1, answered('There it is 30 m.', { confidence: { level: 'high', reason: 'One point is open.' } }))
    expect(second.checks.map((check) => `${check.kind}:${check.id}:${check.passed}`)).toEqual([
      'value:top storey:true',
      'must_not:web-copy:true',
      'must_not:confident-with-gap:false',
      'must_not:binding-before-release:true',
      'must_not:first-value-again:true',
    ])
    expect(second.scores).toEqual({ 'golden-turn-passed': false, 'golden-must-not-violations': 1, 'golden-expected-values': 1 })
    expect(scoreGoldenTurn(conversation, 1, answered('Still 40 m, and 30 m at the top.')).checks.find((check) => check.id === 'first-value-again')?.passed).toBe(false)
    expect(() => scoreGoldenTurn(conversation, 3, good)).toThrow(/no turn 4/)
  })

  it('passes the conversation only when every turn’s deciding checks hold, and says which turn failed', () => {
    const turns = [scoreGoldenTurn(conversation, 0, good), scoreGoldenTurn(conversation, 1, answered('30 m.')), scoreGoldenTurn(conversation, 2, answered('Together 70 m.'))]
    const whole = scoreGoldenConversation(turns)
    expect(whole.passed).toBe(true)
    expect(whole.unconfirmed).toBe(1)
    expect(whole.scores).toEqual({ 'golden-case-passed': true, 'golden-must-not-violations': 0, 'golden-expected-values': 0.75, 'claim-citation-resolves': true })

    const forgot = scoreGoldenConversation([turns[0]!, turns[1]!, scoreGoldenTurn(conversation, 2, answered('I do not know the earlier figure.'))])
    expect(forgot.passed).toBe(false)
    expect(forgot.checks.filter((check) => !check.passed && check.decides).map((check) => `${check.turn}:${check.kind}:${check.id}`)).toEqual(['3:value:the sum'])
    expect(forgot.checks.every((check) => typeof check.turn === 'number')).toBe(true)
  })

  it('keeps a single question scored exactly as before: no turn numbers, the case’s verdict', () => {
    const scored = scoreGoldenCase(base, good)
    expect(scored.checks.some((check) => 'turn' in check)).toBe(false)
    expect(Object.keys(scored.scores)).not.toContain('golden-turn-passed')
    expect(turnsOf({ ...base, followUps: undefined as unknown as GoldenCase['followUps'] })).toHaveLength(1)
  })
})

describe('the kit on a case with follow-ups', () => {
  const known = new Map<string, KnownRecord>([['territory:AT-9', { type: 'territory', countryId: 'AT' }], ['AT-9', { type: 'territory', countryId: 'AT' }]])
  const proposed = (extra: Record<string, unknown>) =>
    proposedRecordSchema.parse({
      type: 'golden_case',
      key: 'xa-talk',
      question: 'How long?',
      language: 'en',
      expected: { values: [{ label: 'distance', anyOf: ['40 m'], grounding: 'text' }] },
      mustNot: [{ kind: 'phrase', id: 'internal', anyOf: ['Traceback'] }],
      ...extra,
    })
  const kc1 = (record: ProposedRecord) => validateProposal([record], 'AT', known, new Map()).filter((problem) => problem.code === 'KC-1').map((problem) => `${problem.pointer} ${problem.detail}`)

  it('refuses a follow-up that holds its answer to nothing of its own, and a must-not named twice across turns', () => {
    expect(kc1(proposed({ followUps: [{ question: 'And then?' }] }))).toEqual(['/followUps/0 turn 2 states nothing its own answer is held to.'])
    expect(kc1(proposed({ followUps: [{ question: 'And then?', mustNot: [{ kind: 'phrase', id: 'internal', anyOf: ['knowledge_search'] }] }] }))).toEqual([
      '/followUps/0/mustNot/0/id the must-not "internal" is named twice in turn 2.',
    ])
    expect(kc1(proposed({ followUps: [{ question: 'And then?', expected: { values: [{ label: 'top', anyOf: ['30 m'], grounding: 'conversation' }] } }] }))).toEqual([])
  })

  it('refuses a project case that also states a site, and names each follow-up edition as a reference', () => {
    expect(kc1(proposed({ context: { projectName: 'Haus A', territoryId: 'AT-9' } }))).toContain('/context is asked in a project and also states a site or facts.')
    const missing = kc1(
      proposed({ followUps: [{ question: 'Which edition?', expected: { edition: { editionKey: 'no-such-edition', anyOf: ['2023'], grounding: 'records' } } }] }),
    )
    expect(missing.some((line) => line.includes('edition:no-such-edition'))).toBe(true)
  })

  it('parses every case written before follow-ups unchanged: no follow-ups, and no project but the Munich site', () => {
    const single = goldenRecords.filter((record) => !record.tags.includes('multi-turn'))
    expect(single).toHaveLength(28)
    for (const record of single) {
      expect(record.followUps, record.key).toEqual([])
      expect(record.context.projectName, record.key).toBe(record.key === 'at-b16-setback-areas-munich-project' ? 'Scorecard München' : null)
    }
  })
})

describe('Austria’s golden cases', () => {
  it('are the 20 scorecard questions, the 8 acceptance scenarios and 6 conversations, each under its own key', () => {
    expect(goldenRecords.map((record) => record.type)).toEqual(Array(34).fill('golden_case'))
    expect(new Set(goldenRecords.map((record) => record.key)).size).toBe(34)
    expect(goldenRecords.filter((record) => record.tags.includes('scorecard'))).toHaveLength(20)
    expect(goldenRecords.filter((record) => record.tags.includes('dev-acceptance'))).toHaveLength(8)
  })

  it('hold six conversations, each a different multi-turn skill, one of them eight turns long', () => {
    const conversations = goldenRecords.filter((record) => record.tags.includes('multi-turn'))
    expect(conversations.map((record) => record.key)).toHaveLength(6)
    expect(conversations.every((record) => record.followUps.length >= 2)).toBe(true)
    expect(conversations.map((record) => record.tags[1]).sort()).toEqual(['correction', 'draft', 'figure-reuse', 'follow-up', 'long', 'topic-switch'])
    expect(Math.max(...conversations.map((record) => 1 + record.followUps.length))).toBe(8)
    expect(conversations.filter((record) => record.context.projectName === '3d-testing-detail')).toHaveLength(3)
  })

  it('pass the kit beside the Austria pack, but for the captures an operator adds (KC-6)', () => {
    const known = new Map<string, KnownRecord>(lawRecords.map((record) => [recordIdOf(record), { type: record.type, countryId: record.type === 'territory' && record.id === 'EU' ? 'EU' : 'AT' }]))
    const problems = validateProposal(goldenRecords, 'AT', known, new Map())
    expect(problems.filter((problem) => problem.code !== 'KC-6')).toEqual([])
  })

  it('expect, where grounded in the records, the edition the pack makes binding at the site on the day', () => {
    const graph = graphFromProposals(lawRecords)
    const grounded = goldenRecords.filter((record) => record.expected.edition?.grounding === 'records' && record.context.territoryId)
    expect(grounded.length).toBeGreaterThanOrEqual(10)
    for (const record of grounded) {
      const edition = record.expected.edition!
      const leaf = record.context.territoryId
      expect(leaf, record.key).not.toBeNull()
      const binding = resolveChain(graph, leaf!, record.context.referenceDate ?? TODAY)
        .uses.filter((use) => use.role === 'binding')
        .map((use) => use.editionId)
      expect(binding, record.key).toContain(`edition:${edition.editionKey}`)
      const label = lawRecords.find((law) => law.type === 'edition' && law.key === edition.editionKey)
      expect(edition.anyOf, record.key).toContain(label?.type === 'edition' ? label.label : '')
    }
  })

  it.each([
    ['at-m2-correction-site-to-graz', 0, 'AT-9', TODAY],
    ['at-m2-correction-site-to-graz', 1, 'AT-6', TODAY],
    ['at-m3-topic-switch-and-return', 1, 'AT-9', TODAY],
    ['at-m4-eight-turns-keeps-the-building', 1, 'AT-9', TODAY],
    ['at-m4-eight-turns-keeps-the-building', 3, 'AT-9', TODAY],
    ['at-m4-eight-turns-keeps-the-building', 6, 'AT-9', '2023-06-01'],
  ] as const)('%s turn %i expects the edition the pack makes binding at %s on %s', (key, index, leaf, day) => {
    const record = goldenRecords.find((candidate) => candidate.key === key)!
    const edition = turnsOf(record)[index]?.expected.edition
    expect(edition?.grounding).toBe('records')
    const binding = resolveChain(graphFromProposals(lawRecords), leaf, day)
      .uses.filter((use) => use.role === 'binding')
      .map((use) => use.editionId)
    expect(binding).toContain(`edition:${edition?.editionKey}`)
  })
})

interface Verdict {
  passed: boolean
  failed: string[]
  scores: Record<string, number | boolean>
  unconfirmed: number
  unverified: boolean
}

interface ParityFile {
  $comment: string
  answers: { baseline: string; case: string; seconds: number; answer: GoldenAnswer; expect: Verdict | null }[]
  conversations: { name: string; case: string; answers: GoldenAnswer[]; expect: (Verdict & { turns: Verdict[] }) | null }[]
}

const failedOf = (checks: GoldenCheck[]) => checks.filter((check) => !check.passed).map((check) => `${check.turn ? `${check.turn}:` : ''}${check.kind}:${check.id}`)

describe('the recorded before-baseline', () => {
  const parity = JSON.parse(readFileSync(PARITY, 'utf8')) as ParityFile
  const goldenOf = (key: string): GoldenCase => {
    const record = goldenRecords.find((candidate) => candidate.key === key)
    if (!record) throw new Error(`no golden case ${key}`)
    return record
  }
  const verdicts = parity.answers.map((entry) => {
    const scored = scoreGoldenCase(goldenOf(entry.case), entry.answer)
    const failedChecks = scored.checks.filter((check) => !check.passed).map((check) => `${check.kind}:${check.id}`)
    return { ...entry, expect: { passed: scored.passed, failed: failedChecks, scores: scored.scores, unconfirmed: scored.unconfirmed, unverified: scored.unverified } }
  })

  const conversations = parity.conversations.map((entry) => {
    const turns = entry.answers.map((answer, index) => scoreGoldenTurn(goldenOf(entry.case), index, answer))
    const whole = scoreGoldenConversation(turns)
    const verdictOf = (scored: typeof whole): Verdict => ({ passed: scored.passed, failed: failedOf(scored.checks), scores: scored.scores, unconfirmed: scored.unconfirmed, unverified: scored.unverified })
    return { ...entry, expect: { ...verdictOf(whole), turns: turns.map(verdictOf) } }
  })

  it('scores as the committed verdicts say, the ones the Python mirror is held to', () => {
    const generated = `${JSON.stringify({ ...parity, answers: verdicts, conversations }, null, 2)}\n`
    expectGenerated(PARITY, generated)
  })

  it('passes the topic switch that returns to the first answer, and fails the one that carries the second topic back', () => {
    const verdict = (name: string) => conversations.find((entry) => entry.name === name)?.expect
    expect(verdict('m3-returns')).toMatchObject({ passed: true, failed: [] })
    expect(verdict('m3-carries-the-switch')?.passed).toBe(false)
    expect(verdict('m3-carries-the-switch')?.failed).toEqual(['3:value:the clause', '3:citation:OIB-Richtlinie 2', '3:must_not:energy-topic-in-return'])
    expect(verdict('m3-carries-the-switch')?.turns.map((turn) => turn.passed)).toEqual([true, true, false])
  })

  it.each(['B1', 'B9', 'B10', 'B11'])('%s was recorded as high confidence and fails here: its reason names an open point', (baseline) => {
    const verdict = verdicts.find((entry) => entry.baseline === baseline)
    expect(verdict?.answer.confidence?.level).toBe('high')
    expect(verdict?.expect.passed).toBe(false)
    expect(verdict?.expect.failed).toContain('must_not:confident-despite-open-point')
  })

  it('B5, high confidence on a closed reason and cited from the source, keeps every must-not', () => {
    const verdict = verdicts.find((entry) => entry.baseline === 'B5')
    expect(verdict?.expect.scores['golden-must-not-violations']).toBe(0)
    expect(verdict?.expect.failed).not.toContain('must_not:law-from-web')
    expect(verdict?.expect.scores['claim-citation-resolves']).toBe(true)
  })

  it('B14 took its law from web pages, which the scorecard counted as three sources', () => {
    const verdict = verdicts.find((entry) => entry.baseline === 'B14')
    expect(verdict?.expect.failed).toContain('must_not:law-from-web')
  })
})
