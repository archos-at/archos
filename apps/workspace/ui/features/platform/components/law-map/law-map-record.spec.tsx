import { render, screen, within } from '@/test-utils'
import { describe, expect, test, vi } from 'vitest'
import type { LawMap } from '@/lib/base-knowledge/platform/law-map'
import type { RevisionView } from '@/lib/base-knowledge/platform/wire'
import type { ReviewUnit } from '@/lib/base-knowledge/platform/law-map-review'
import { Entries } from './law-map-entries'
import { namer, RecordBody } from './law-map-record'

vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }))

const revision = (type: string, recordId: string, body: Record<string, unknown>): RevisionView =>
  ({
    revisionId: `rev-${recordId}`,
    recordId,
    type,
    createdBy: 'author',
    citations: [],
    claims: Object.entries(body).map(([path, value]) => ({ path, value, decision: null })),
  }) as unknown as RevisionView

const MAP: LawMap = {
  countryId: 'XA',
  territories: new Map([['XA-1', { id: 'XA-1', name: 'Nordland', kind: 'state', parentIds: ['XA'] }]]) as unknown as LawMap['territories'],
  rootIds: ['XA'],
  topics: [{ workId: 'work:mc-2', designation: 'MC 2', title: 'Fire' }],
  editions: new Map([['edition:mc-2-2023', { id: 'edition:mc-2-2023', workId: 'work:mc-2', label: '2023', issuedOn: null, text: null, review: 'open' }]]) as unknown as LawMap['editions'],
  statutes: [],
  statements: [],
  otherWorks: [],
  looseTexts: [],
}

const SOURCE = revision('source', 'source:xa-guidelines', {
  title: 'Model Code guidelines',
  territoryId: 'XA',
  protocol: 'web_document',
  format: 'pdf_document',
  hosts: ['www.guidelines.xa.example'],
  dataFlow: 'public_only',
  monitorKind: 'none',
  monitorIntervalHours: 24,
  licence: 'public_open',
  config: {
    id: 'xa-guidelines',
    terms: { url: 'https://www.guidelines.xa.example/terms', licence: 'public_open', attribution: '© Institute of Building', checked: '2026-11-01' },
    access: {
      documents: [
        { id: 'mc-2', url: 'https://www.guidelines.xa.example/mc-2.pdf', title: 'MC 2' },
        { id: 'mc-3', url: 'https://www.guidelines.xa.example/mc-3.pdf', title: 'MC 3' },
      ],
    },
    engine: {},
    fixtures: [{ name: 'mc-2-reads', operation: 'document', args: { id: 'mc-2' }, responses: { 'https://www.guidelines.xa.example/mc-2.pdf': { capture_id: 'c1' } }, expect: { min_passages: 30 } }],
  },
})

const CASE = revision('golden_case', 'golden_case:nordland-escape', {
  question: 'How long may the escape route to the stair be?',
  language: 'en',
  context: { territoryId: 'XA-1', facts: { storeys: 4 }, referenceDate: null, note: null },
  expected: {
    values: [{ label: 'longest escape route', anyOf: ['40 m'], grounding: 'text' }],
    edition: { editionKey: 'mc-2-2023', anyOf: ['MC 2 2023'], role: null, grounding: 'records' },
    citations: [],
  },
  mustNot: [{ kind: 'source', id: 'web-copy', sourceKinds: ['web'], naming: [] }],
  tags: [],
})

const body = (one: RevisionView) => render(<RecordBody revision={one} name={namer(MAP, [SOURCE, CASE])} />)

describe('RecordBody', () => {
  test('says that an agent approved a record, and links the official page it was compared with', () => {
    const page = 'https://law.example.org/act-1'
    body({ ...CASE, agentApproval: { approvedFor: 'someone', comparedWith: [{ sourceId: 'official', url: page, sha256: 'a'.repeat(64), comparedAt: '2026-12-27T15:14:00Z' }], readBy: { model: 'vendor/reader', readAt: '2026-12-27T15:15:00Z' } } })
    const shown = screen.getByTestId('agent-approval')
    expect(shown).toHaveTextContent('Approved for another person by an agent, without a person reading it first.')
    expect(within(shown).getByRole('link')).toHaveAttribute('href', page)
    expect(shown).toHaveTextContent(/by a second model without a doubt \(vendor\/reader\)/)
  })

  test('says what the second reader doubted, so that a person can decide', () => {
    body({ ...CASE, readerDoubts: [{ claim: 'entry', kind: 'left_out', detail: 'Point 2.2 is excepted.' }] })
    expect(screen.getByTestId('reader-doubts')).toHaveTextContent('The entry leaves something out: Point 2.2 is excepted.')
    expect(screen.queryByTestId('agent-approval')).not.toBeInTheDocument()
  })

  test.each([
    ['opens an entry with a doubt beside the button that confirms it', [{ claim: 'entry' as const, kind: 'left_out' as const, detail: 'Point 2.2 is excepted.' }], true],
    ['keeps an entry without a doubt closed', undefined, false],
  ])('%s', (_, readerDoubts, open) => {
    const unit = { key: 'unit', revisions: [{ ...CASE, readerDoubts }] } as unknown as ReviewUnit
    render(<Entries unit={unit} map={MAP} captures={new Map()} />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', String(open))
    expect(screen.queryAllByTestId('reader-doubts')).toHaveLength(open ? 1 : 0)
  })

  test('says nothing of an agent on a record a person approved', () => {
    body(CASE)
    expect(screen.queryByTestId('agent-approval')).not.toBeInTheDocument()
  })

  test('says a source in words: its host, licence and attribution, monitoring, documents and test', () => {
    body(SOURCE)
    const shown = screen.getByTestId('record-source:xa-guidelines')
    expect(shown).toHaveTextContent('Fetched from www.guidelines.xa.example')
    expect(shown).toHaveTextContent('Licence: public, free to reuse · “© Institute of Building” · terms')
    expect(shown).toHaveTextContent('Monitoring: off')
    expect(within(shown).getByRole('link', { name: 'MC 3' })).toHaveAttribute('href', 'https://www.guidelines.xa.example/mc-3.pdf')
    expect(shown).toHaveTextContent('Test: MC 2 reads with ≥ 30 passages')
    expect(shown).not.toHaveTextContent('capture_id')
  })

  test('says a test question in words: the question, its site, what a right answer says and what it must not do', () => {
    body(CASE)
    const shown = screen.getByTestId('record-golden_case:nordland-escape')
    expect(shown).toHaveTextContent('How long may the escape route to the stair be?')
    expect(shown).toHaveTextContent('Asked for: Nordland')
    expect(shown).toHaveTextContent('Facts: storeys = 4')
    expect(shown).toHaveTextContent('longest escape route: “40 m”')
    expect(shown).toHaveTextContent('Rests on: MC 2 · 2023 (“MC 2 2023”)')
    expect(shown).toHaveTextContent('Must not: cite a source of kind web')
  })

  test('names a text by its work and edition, never by its record id', () => {
    const name = namer(MAP, [
      revision('work', 'work:oib-rl-1-erlaeuterungen', { kind: 'model_code', title: 'Erläuternde Bemerkungen zu OIB-Richtlinie 1' }),
      revision('edition', 'edition:oib-rl-1-erlaeuterungen-2023', { workId: 'work:oib-rl-1-erlaeuterungen', label: 'Ausgabe Mai 2023' }),
      revision('manifestation', 'manifestation:oib-rl-1-erlaeuterungen-2023-text', { editionId: 'edition:oib-rl-1-erlaeuterungen-2023', corpusFile: 'oib-rl-1-erlaeuterungen-2023-text.pdf' }),
      revision('manifestation', 'manifestation:elsewhere-text', { editionId: 'edition:released-before', corpusFile: 'elsewhere.pdf' }),
    ])
    expect(name('manifestation:oib-rl-1-erlaeuterungen-2023-text')).toBe('Erläuternde Bemerkungen zu OIB-Richtlinie 1 · Ausgabe Mai 2023')
    expect(name('edition:mc-2-2023')).toBe('MC 2 · 2023')
    expect(name('manifestation:elsewhere-text')).toBe('elsewhere.pdf')
  })
})
