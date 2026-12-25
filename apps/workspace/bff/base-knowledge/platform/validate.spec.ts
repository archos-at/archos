/**
 * @vitest-environment node
 *
 * The validation kit (`validate.ts`): a proposal that names nothing it may
 * name, lies outside its request's country, or cites what was never captured,
 * is caught before it is written, with a problem pointing at the field.
 */
import { describe, expect, it } from 'vitest'
import { INVENTED_STAIRS } from '@/lib/bim/rule-basis.fixtures'
import { proposedRecordSchema } from './wire'
import { type DatedPlatformEdition, type KnownCapture, type KnownRecord, type Problem, NO_COVERAGE_WARNING, releaseWarnings, validateProposal } from './validate'
import { bodyOf, claimsOf, recordIdOf } from './records'

const CAPTURE = '6f0c1a7e-2b7d-4c55-9a3e-6d1f0b2a9c11'
const UPLOAD = '7a1d2b8f-3c8e-4d66-8b4f-7e2a1c3b0d22'
const PAGE = 'MA 37 – Baupolizei. Die Magistratsabteilung 37 ist die Baubehörde erster Instanz für Wien.'
const CAPTURES = new Map<string, KnownCapture>([
  [CAPTURE, { text: PAGE, basis: 'fetched' }],
  [UPLOAD, { text: null, basis: 'operator_supplied' }],
])
const cited = (quote = 'MA 37 – Baupolizei') => [{ captureId: CAPTURE, quote }]

const parse = (records: unknown[]) => records.map((record) => proposedRecordSchema.parse(record))
const KNOWN = new Map<string, KnownRecord>([
  ['AT', { type: 'territory', countryId: 'AT' }],
  ['AT-9', { type: 'territory', countryId: 'AT' }],
])
const ma37 = (extra: Record<string, unknown> = {}) => ({
  type: 'authority',
  key: 'ma37',
  name: 'MA 37',
  seatTerritoryId: 'AT-9',
  competenceTerritoryIds: ['AT-9'],
  citations: cited(),
  ...extra,
})

function kit(records: ReturnType<typeof parse>, country: string, known: ReadonlyMap<string, KnownRecord>, existing: DatedPlatformEdition[] = []): Problem[] {
  return validateProposal(records, country, known, CAPTURES, existing).filter((problem) => problem.code !== 'KC-6')
}

describe('validateProposal', () => {
  it('accepts an authority whose territories exist and whose quote is in its capture (positive control)', () => {
    expect(validateProposal(parse([ma37()]), 'AT', KNOWN, CAPTURES)).toEqual([])
  })

  it('names a seat territory that is not imported, and a territory outside the request’s country, by pointer', () => {
    const records = parse([
      ma37({ seatTerritoryId: 'AT-8' }),
      { type: 'territory', id: 'DE-BY', kind: 'state', name: 'Bayern', parents: [{ id: 'AT' }], citations: cited() },
    ])
    const found = validateProposal(records, 'AT', KNOWN, CAPTURES).map((p) => `${p.code} ${p.index} ${p.pointer}: ${p.detail}`)
    expect(found).toContainEqual(expect.stringContaining('KC-1 0 /seatTerritoryId: names territory AT-8'))
    expect(found).toContainEqual(expect.stringContaining('KC-1 1 /id: DE-BY lies outside AT'))
  })

  it('names a competence territory that is not imported, by pointer', () => {
    const found = validateProposal(parse([ma37({ competenceTerritoryIds: ['AT-9', 'AT-8'] })]), 'AT', KNOWN, CAPTURES).map((p) => `${p.code} ${p.pointer}`)
    expect(found).toContainEqual(expect.stringMatching(/^KC-1 \/competenceTerritoryIds\/1/))
  })

  it('refuses an edition of a work that is neither on the platform nor in the batch, and an inverted interval', () => {
    const records = parse([{ type: 'edition', key: 'e1', workKey: 'nowhere', label: '2020', inForceFrom: '2021-01-01', inForceTo: '2020-01-01' }])
    expect(kit(records, 'AT', KNOWN).map((problem) => problem.code).sort()).toEqual(['KC-1', 'KC-3'])
  })

  it('keeps a record’s type and its country', () => {
    const records = parse([{ type: 'territory', id: 'AT-9', kind: 'state', name: 'Wien', parents: [{ id: 'AT' }] }])
    const known = new Map<string, KnownRecord>([...KNOWN, ['AT-9', { type: 'territory', countryId: 'DE' }]])
    expect(kit(records, 'AT', known)).toContainEqual(expect.objectContaining({ detail: expect.stringContaining('belongs to DE') }))
  })

  describe('KC-6: a quote is checked against its capture, whoever proposed it', () => {
    const kc6 = (record: Record<string, unknown>) =>
      validateProposal(parse([record]), 'AT', KNOWN, CAPTURES).filter((problem) => problem.code === 'KC-6').map((problem) => problem.pointer)

    it('refuses a record that cites no capture, or only a bare link', () => {
      expect(kc6(ma37({ citations: [] }))).toEqual(['/citations'])
      expect(kc6(ma37({ citations: [{ url: 'https://www.wien.gv.at/ma37' }] }))).toEqual(['/citations', '/citations/0/url'])
    })

    it('refuses a quote the capture does not hold: a made-up page proves nothing', () => {
      expect(kc6(ma37({ citations: cited('MA 37 – Bauamt Graz') }))).toEqual(['/citations/0/quote'])
    })

    it('refuses a quote too short to show anything: "Wi" is in "Wien"', () => {
      expect(kc6(ma37({ citations: cited('MA 37') }))).toEqual(['/citations/0/quote'])
      expect(kc6({ type: 'territory', id: 'AT-9', kind: 'state', name: 'Wien', parents: [{ id: 'AT' }], citations: cited('Wi') })).toContain('/citations/0/quote')
    })

    it('refuses quotes that never name what the record claims to be', () => {
      expect(kc6(ma37({ citations: cited('Baubehörde erster Instanz für Wien') }))).toEqual(['/citations'])
    })

    it('refuses a capture of another request, a citation without a quote, and a capture without text', () => {
      expect(kc6(ma37({ citations: [{ captureId: '00000000-0000-4000-8000-000000000000', quote: 'MA 37 – Baupolizei' }] }))).toEqual([
        '/citations/0/captureId',
      ])
      expect(kc6(ma37({ citations: [{ captureId: CAPTURE }] }))).toEqual(['/citations/0/quote'])
      expect(kc6(ma37({ citations: [{ captureId: UPLOAD, quote: 'MA 37 – Baupolizei' }] }))).toEqual(['/citations/0/captureId'])
    })

    it('finds a compound a PDF hyphenated across a line, and still not the compound with a word changed', () => {
      const pdf = 'im Sinne des § 3 des Bundes-\nImmissionsschutzgesetzes sowie Auswirkungen'
      const capture = new Map<string, KnownCapture>([[CAPTURE, { text: `MA 37 – Baupolizei. ${pdf}`, basis: 'fetched' }]])
      const check = (quote: string) =>
        validateProposal(parse([ma37({ citations: [...cited(), ...cited(quote)] })]), 'AT', KNOWN, capture)
          .filter((problem) => problem.code === 'KC-6')
          .map((problem) => problem.pointer)
      expect(check('im Sinne des § 3 des Bundes-Immissionsschutzgesetzes')).toEqual([])
      expect(check('im Sinne des § 3 des Landes-Immissionsschutzgesetzes')).toEqual(['/citations/1/quote'])
    })

    it('finds a word the PDF broke at a line end, quoted as it reads on the page', () => {
      const capture = new Map<string, KnownCapture>([
        [CAPTURE, { text: 'MA 37 – Baupolizei. in höchs-\ntens 40 m Gehweglänge erreichbar', basis: 'fetched' }],
      ])
      const check = (quote: string) =>
        validateProposal(parse([ma37({ citations: [...cited(), ...cited(quote)] })]), 'AT', KNOWN, capture)
          .filter((problem) => problem.code === 'KC-6')
          .map((problem) => problem.pointer)
      expect(check('in höchstens 40 m Gehweglänge')).toEqual([])
      expect(check('in höchs-\ntens 40 m Gehweglänge')).toEqual([])
      expect(check('in mindestens 40 m Gehweglänge')).toEqual(['/citations/1/quote'])
    })

    it('finds a quote across line breaks, typographic dashes and case, and nothing paraphrased', () => {
      expect(kc6(ma37({ citations: cited('ma 37 - baupolizei.') }))).toEqual([])
      expect(kc6(ma37({ citations: [...cited(), ...cited('Baubehörde erster\n  Instanz für Wien')] }))).toEqual([])
      expect(kc6(ma37({ citations: [...cited(), ...cited('Baubehörde erster Instanz in Wien')] }))).toEqual(['/citations/1/quote'])
    })

    it('holds a ruleset to it too: no capture, no ruleset', () => {
      const ruleset = {
        type: 'ruleset',
        key: 'at-9-reference-date',
        values: {
          purpose: 'reference_date',
          territoryIds: ['AT-9'],
          validFrom: '2000-01-01',
          body: {
            kind: 'table',
            payloadSchema: 'decision_table.v1',
            payload: { inputs: [{ key: 'filed_on', type: 'date' }], output: { type: 'event', events: ['filed_on'] }, rows: [], otherwise: { undetermined: true } },
          },
        },
      }
      expect(kc6(ruleset)).toEqual(['/citations'])
      expect(kc6({ ...ruleset, citations: cited() })).toEqual([])
    })

    it('gives each problem as an RFC 9457 member with a type per check and a hint', () => {
      const [problem] = validateProposal(parse([ma37({ citations: [] })]), 'AT', KNOWN, CAPTURES)
      expect(problem).toMatchObject({ type: 'urn:problem-type:knowledge-check:kc-6', code: 'KC-6', recordId: 'authority:ma37', index: 0 })
      expect(problem?.hint).toContain('platform-knowledge-citation-capture')
    })
  })
  const work = {
    type: 'work',
    key: 'wien-bo',
    kind: 'statute',
    title: 'Bauordnung für Wien',
    territoryIds: ['AT-9'],
  }
  const referenceRule = (examples: unknown[]) => ({
    type: 'ruleset',
    key: 'at-9-reference-date',
    values: {
      purpose: 'reference_date',
      territoryIds: ['AT-9'],
      workIds: ['work:wien-bo'],
      validFrom: '2000-01-01',
      body: {
        kind: 'table',
        payloadSchema: 'decision_table.v1',
        payload: {
          inputs: [{ key: 'filed_on', type: 'date' }],
          output: { type: 'event', events: ['filed_on'] },
          rows: [
            { id: 'filed', when: { '<=': ['0000-01-01', { var: 'filed_on' }] }, then: 'filed_on' },
          ],
          otherwise: { undetermined: true },
          examples,
        },
      },
    },
  })

  it('accepts a reference-date ruleset for a work in the batch whose examples hold (positive control)', () => {
    const records = parse([
      work,
      referenceRule([{ facts: { filed_on: '2023-01-01' }, expect: { then: 'filed_on' } }]),
    ])
    expect(kit(records, 'AT', KNOWN)).toEqual([])
  })

  it('KC-5: refuses a ruleset whose own example does not hold, and KC-1 a work it names that does not exist', () => {
    const records = parse([referenceRule([{ facts: {}, expect: { then: 'filed_on' } }])])
    expect(
      kit(records, 'AT', KNOWN)
        .map((problem) => problem.code)
        .sort()
    ).toEqual(['KC-1', 'KC-5'])
  })

  it('KC-6: finds every quote of a requirement in a capture the record cites', () => {
    const stairs = { ...INVENTED_STAIRS, exceptions: [] }
    const page = stairs.statements.map((entry) => entry.quote).join('\n')
    const [record] = parse([
      {
        type: 'ruleset',
        key: 'stairs',
        values: {
          purpose: 'requirement',
          territoryIds: ['AT-9'],
          validFrom: '2020-01-01',
          basisEditionId: 'edition:stairs-7',
          body: { kind: 'requirement', payloadSchema: 'requirement.v1', payload: stairs },
        },
        citations: cited(stairs.statements[1].quote),
      },
    ])
    const known = new Map<string, KnownRecord>([...KNOWN, ['edition:stairs-7', { type: 'edition', countryId: 'AT' }]])
    const pointers = (text: string) =>
      validateProposal([record], 'AT', known, new Map([[CAPTURE, { text, basis: 'fetched' as const }]])).map((found) => `${found.code} ${found.pointer}`)
    expect(pointers(page)).toEqual([])
    expect(pointers(page.replace('| 19,5 |', '| 19 |'))).toEqual(['KC-6 /values/body/payload/statements/2/quote'])
  })

  it('KC-5: runs an edition scope’s own examples, and accepts it when they hold (ADR-0178)', () => {
    const scoped = (expected: boolean) => ({
      type: 'edition',
      key: 'oib-rl-2-1-2023',
      workKey: 'oib-rl-2-1',
      label: '2023',
      appliesWhen: {
        inputs: [{ key: 'uses', type: 'codes' }],
        output: { type: 'boolean' },
        rows: [{ id: 'production', when: { in: ['production', { var: 'uses' }] }, then: true }],
        otherwise: { then: false },
        examples: [{ facts: { uses: ['production'] }, expect: { then: expected } }],
      },
    })
    const known = new Map<string, KnownRecord>([...KNOWN, ['work:oib-rl-2-1', { type: 'work', countryId: 'AT' }]])
    const codes = (expected: boolean) => kit(parse([scoped(expected)]), 'AT', known).map((problem) => problem.code)
    expect(codes(true)).not.toContain('KC-5')
    expect(codes(false)).toContain('KC-5')
    expect(kit(parse([scoped(false)]), 'AT', known).find((problem) => problem.code === 'KC-5')?.pointer).toBe('/appliesWhen')
  })

  it('KC-3: refuses two editions of one work in force on the same day, and accepts them back to back', () => {
    const edition = (key: string, inForceFrom: string, inForceTo: string | null) => ({
      type: 'edition',
      key,
      workKey: 'wien-bo',
      label: key,
      inForceFrom,
      inForceTo,
    })
    const backToBack = parse([
      work,
      edition('e2018', '2018-09-01', '2024-01-01'),
      edition('e2024', '2024-01-01', null),
    ])
    expect(kit(backToBack, 'AT', KNOWN)).toEqual([])
    const overlapping = parse([
      work,
      edition('e2018', '2018-09-01', '2024-01-02'),
      edition('e2024', '2024-01-01', null),
    ])
    expect(kit(overlapping, 'AT', KNOWN)).toEqual([
      expect.objectContaining({ code: 'KC-3', key: 'e2018' }),
    ])
    expect(kit(parse([work, edition('e2018', '2018-09-01', '2023-12-31'), edition('e2024', '2024-01-01', null)]), 'AT', KNOWN)).toEqual([
      expect.objectContaining({ code: 'KC-3', key: 'e2018', pointer: '/inForceTo', detail: expect.stringContaining('plus one') }),
    ])
    expect(kit(parse([work, edition('e2024', '2024-01-01', '2024-01-01')]), 'AT', KNOWN)).toEqual([
      expect.objectContaining({ code: 'KC-3', pointer: '/inForceTo' }),
    ])
  })

  it('refuses a transition whose output is not old_law, new_law or choice when it is proposed', () => {
    const result = proposedRecordSchema.safeParse({
      type: 'edition',
      key: 'e2024',
      workKey: 'wien-bo',
      label: '2024',
      transition: {
        inputs: [{ key: 'filed_on', type: 'date' }],
        output: { type: 'boolean' },
        rows: [],
        otherwise: { then: true },
      },
    })
    expect(result.success).toBe(false)
  })

  it('KC-3: refuses a new edition overlapping one already on the platform, unless the batch closes the old one', () => {
    const known = new Map<string, KnownRecord>([...KNOWN, ['work:wien-bo', { type: 'work', countryId: 'AT' }]])
    const published = [{ id: 'edition:e2018', workId: 'work:wien-bo', inForceFrom: '2018-09-01', inForceTo: null }]
    const edition = (key: string, inForceFrom: string, inForceTo: string | null) => ({ type: 'edition', key, workKey: 'wien-bo', label: key, inForceFrom, inForceTo })
    const alone = parse([edition('e2024', '2024-01-01', null)])
    expect(kit(alone, 'AT', known, published)).toEqual([
      expect.objectContaining({ code: 'KC-3', key: 'e2024', detail: expect.stringContaining('edition:e2018') }),
    ])
    const closing = parse([edition('e2018', '2018-09-01', '2024-01-01'), edition('e2024', '2024-01-01', null)])
    expect(kit(closing, 'AT', known, published)).toEqual([])
    expect(kit(alone, 'AT', known, [{ ...published[0], workId: 'work:other' }])).toEqual([])
  })

  describe('a golden case', () => {
    const golden = (extra: Record<string, unknown> = {}) => ({
      type: 'golden_case',
      key: 'stair',
      question: 'Wie lang darf der Fluchtweg sein?',
      language: 'de-AT',
      context: { territoryId: 'AT-9' },
      expected: { values: [{ label: 'distance', anyOf: ['40 m'], grounding: 'text' }] },
      ...extra,
    })
    const pointers = (records: unknown[], known: ReadonlyMap<string, KnownRecord> = KNOWN) => kit(parse(records), 'AT', known).map((p) => `${p.code} ${p.pointer}: ${p.detail}`)

    it('passes with a site that exists and one thing an answer is held to (positive control)', () => {
      expect(pointers([golden()])).toEqual([])
      expect(pointers([golden({ context: {}, expected: {}, mustNot: [{ kind: 'source', id: 'no-web', sourceKinds: ['web'] }] })])).toEqual([])
    })

    it('names a case that holds an answer to nothing, by pointer', () => {
      expect(pointers([golden({ expected: {} })])).toEqual(['KC-1 /expected: states nothing an answer is held to.'])
    })

    it('names a case whose every expectation is unconfirmed and that has no must-not: no run could pass or fail it', () => {
      const unconfirmed = { values: [{ label: 'distance', anyOf: ['40 m'], grounding: 'unconfirmed' }] }
      expect(pointers([golden({ expected: unconfirmed })])).toEqual([expect.stringMatching(/^KC-1 \/expected: has only unconfirmed expectations and no must-not/)])
      expect(pointers([golden({ expected: unconfirmed, mustNot: [{ kind: 'source', id: 'no-web', sourceKinds: ['web'] }] })])).toEqual([])
    })

    it('names a must-not id used twice, an edition nobody proposed and a site that is not imported', () => {
      const twice = [
        { kind: 'phrase', id: 'gap', anyOf: ['offen'] },
        { kind: 'source', id: 'gap', sourceKinds: ['web'] },
      ]
      expect(pointers([golden({ mustNot: twice })])).toEqual(['KC-1 /mustNot/1/id: the must-not "gap" is named twice.'])
      const edition = { editionKey: 'code-2023', anyOf: ['Ausgabe 2023'], grounding: 'records' }
      expect(pointers([golden({ expected: { edition } })])).toEqual([expect.stringMatching(/^KC-1 \/expected\/edition\/editionKey: names edition:code-2023, which is no edition/)])
      expect(pointers([golden({ expected: { edition } })], new Map([...KNOWN, ['edition:code-2023', { type: 'edition', countryId: 'AT' }]]))).toEqual([])
      expect(pointers([golden({ context: { territoryId: 'AT-8' } })])).toEqual([expect.stringMatching(/^KC-1 \/context\/territoryId: names territory AT-8/)])
    })

    it('is held to a captured quote like any record (KC-6)', () => {
      expect(validateProposal(parse([golden()]), 'AT', KNOWN, CAPTURES).map((p) => p.code)).toEqual(['KC-6'])
      expect(validateProposal(parse([golden({ citations: cited() })]), 'AT', KNOWN, CAPTURES)).toEqual([])
    })
  })
})

describe('releaseWarnings', () => {
  const territory = (values: Record<string, unknown>) => {
    const [record] = parse([{ type: 'territory', id: 'XA', kind: 'country', name: 'Xanadu', parents: [], citations: cited(), ...values }])
    return { type: 'territory' as const, recordId: recordIdOf(record), claims: claimsOf(bodyOf(record)) }
  }

  it('warns, and refuses nothing, when the country’s own territory states no coverage', () => {
    expect(releaseWarnings('XA', [territory({})])).toEqual([{ code: 'country_states_no_coverage', recordId: 'XA', detail: NO_COVERAGE_WARNING }])
    expect(NO_COVERAGE_WARNING).toBe('the country states no coverage: a site in it stays at gate none, without binding editions, unless a region on its chain states one')
  })

  it('is quiet when the country states a coverage, for a subdivision, a union, or a request without the country', () => {
    expect(releaseWarnings('XA', [territory({ coverageLevel: 'core' })])).toEqual([])
    expect(releaseWarnings('XA', [territory({ id: 'XA-1', kind: 'state', parents: [{ id: 'XA', validFrom: null, validTo: null }] })])).toEqual([])
    expect(releaseWarnings('XU', [territory({ id: 'XU', kind: 'union' })])).toEqual([])
    expect(releaseWarnings('XA', [])).toEqual([])
  })

  it('is quiet when a region of the request states the coverage the country leaves open', () => {
    const region = territory({ id: 'XA-1', kind: 'state', parents: [{ id: 'XA', validFrom: null, validTo: null }], coverageLevel: 'core' })
    expect(releaseWarnings('XA', [territory({}), region])).toEqual([])
  })
})
