import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/citations/style', () => ({ citationStylesFor: vi.fn(async () => null) }))
vi.mock('@/lib/conversations/repository', () => ({ findConversationTenancy: vi.fn(async () => null) }))
vi.mock('@/lib/projects/repository', () => ({ findProjectProfile: vi.fn(async () => null) }))

import { translatorFor } from '@/i18n/namespace'
import { answerExportCopy } from '@/i18n/namespaces/answer-export'
import { buildAnswerDocument } from '@/lib/answer-export/answer-document'
import { documentSections } from '@/lib/pdf/report-document'
import { answerTextForAgent } from '@/lib/agent-asks/answer-text'
import { answerEvidence } from '@/lib/agent-asks/answer-evidence'
import { messagesForAgent } from '@/lib/conversations/messages-for-agent'
import type { MessageView } from '@/lib/conversations/message-view'
import { answerMarkdown, answerMarkdownWithSources } from '@/features/chat/lib/answer-markdown'
import { buildCitationModel } from '@/features/chat/lib/citations/build'
import { decodeCitations } from '@/features/chat/lib/citations/persistence'
import { sourceListEntries, storedSourceList } from './citation-sources'
import { splitAnswerBody } from '@/features/chat/lib/citations/views'

const ANSWERED_AT = new Date('2026-11-12T09:00:00Z')

const STORED_FILE_NAMES = [
  'oib-rl-2-2023-text-80c174ce27a0.pdf',
  'oib-rl-4-2019-text-bfe3f994b9b6.pdf',
  'bauvo-text-4a9e0c7d1f22.pdf',
]

const ANSWER =
  'Der Fluchtweg darf höchstens 40 m lang sein [1]. Die Brüstung muss 1,00 m hoch sein [2]. ' +
  'Die Landesbauordnung verweist darauf [3].\n\n' +
  '## Quellen\n\n' +
  '[1] [KB] oib-rl-2-2023-text-80c174ce27a0.pdf, p.4\n' +
  '[2] [KB] oib-rl-4-2019-text-bfe3f994b9b6.pdf, p.11\n' +
  '[3] [KB] bauvo-text-4a9e0c7d1f22.pdf, p.2'

const CITATIONS = {
  v: 1,
  sources: [
    {
      number: 1,
      kind: 'building_law',
      lane: 'building_law_oib',
      origin: 'kb',
      title: 'OIB-Richtlinie 2, Ausgabe Mai 2023',
      clause: '5.1.1',
      page: 4,
      file_name: STORED_FILE_NAMES[0],
      citation_key: `${STORED_FILE_NAMES[0]}, p.4`,
      content: `[KB] ${STORED_FILE_NAMES[0]}, p.4`,
      document_id: `doc:base_corpus:${STORED_FILE_NAMES[0]}`,
      collection: 'base_corpus',
    },
    {
      number: 2,
      kind: 'building_law',
      lane: 'building_law_base',
      origin: 'kb',
      title: 'OIB-Richtlinie 4',
      designation: 'OIB-Richtlinie 4',
      edition_id: 'edition:oib-rl-4-2019',
      edition_label: 'Ausgabe April 2019',
      clause: '4.2',
      page: 11,
      file_name: STORED_FILE_NAMES[1],
      citation_key: `${STORED_FILE_NAMES[1]}, p.11`,
      content: `[KB] ${STORED_FILE_NAMES[1]}, p.11`,
      document_id: `doc:base_corpus:${STORED_FILE_NAMES[1]}`,
      collection: 'base_corpus',
    },
    {
      number: 3,
      kind: 'building_law',
      origin: 'kb',
      page: 2,
      file_name: STORED_FILE_NAMES[2],
      citation_key: `${STORED_FILE_NAMES[2]}, p.2`,
      content: `[KB] ${STORED_FILE_NAMES[2]}, p.2`,
      document_id: `doc:base_corpus:${STORED_FILE_NAMES[2]}`,
      collection: 'base_corpus',
    },
  ],
}

const HASH_LIKE = /(?:^|[^0-9a-z])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{10,}(?![0-9a-z])/i

const expectNoStoredName = (surface: string, output: string): void => {
  for (const name of STORED_FILE_NAMES) expect(output, `${surface} shows ${name}`).not.toContain(name)
  expect(output, `${surface} shows a .pdf file name`).not.toMatch(/[\w-]+\.pdf\b/i)
  expect(output, `${surface} shows a hash-like token`).not.toMatch(HASH_LIKE)
}

const german = translatorFor(answerExportCopy, 'de')
const labels = { heading: 'Quellen', untitled: 'Quelle ohne Titel' }
const documents = () => buildCitationModel({ citations: decodeCitations(CITATIONS, ANSWERED_AT) })

const assistantMessage = (metadata?: Record<string, unknown>): MessageView => ({
  id: 'm1',
  conversationId: 'c1',
  role: 'assistant',
  content: ANSWER,
  authorUserId: null,
  authorName: null,
  createdAt: ANSWERED_AT.toISOString(),
  runId: null,
  messageType: 'agent_response',
  mentions: [],
  ...(metadata && { metadata }),
})

describe('every surface names a source from its verified metadata, never from its stored file name', () => {
  beforeEach(() => vi.clearAllMocks())

  const surfaces: Array<[string, () => string | Promise<string>]> = [
    [
      'Word export',
      () =>
        JSON.stringify(
          buildAnswerDocument({ answer: ANSWER, citations: CITATIONS, createdAt: ANSWERED_AT }, german, 'de')
        ),
    ],
    [
      'PDF export',
      () => JSON.stringify(documentSections({ markdown: ANSWER, citations: CITATIONS, title: 'Antwort' }).sections),
    ],
    ['plain copy', () => answerMarkdown(ANSWER, undefined, undefined, { documents: documents(), labels })],
    ['copy with sources', () => answerMarkdownWithSources(splitAnswerBody(ANSWER).body, documents(), labels)],
    ['answer text for agents', () => answerTextForAgent(ANSWER, { citations: CITATIONS, answeredAt: ANSWERED_AT })],
    [
      'messages read by an agent',
      async () =>
        JSON.stringify(
          await messagesForAgent(
            { messages: [assistantMessage({ citations: CITATIONS })], nextCursor: null },
            'c1',
            'org1'
          )
        ),
    ],
    [
      'answer evidence for MCP and A2A',
      () =>
        JSON.stringify(
          answerEvidence(
            { metadata: { citations: CITATIONS }, createdAt: ANSWERED_AT },
            { conversationId: 'c1', projectId: null }
          ).sources?.map(({ name, citation, page, clause }) => ({ name, citation, page, clause }))
        ),
    ],
  ]

  it.each(surfaces)('%s', async (surface, render) => {
    const output = await render()
    expectNoStoredName(surface, output)
    expect(output).toContain('OIB-Richtlinie 2, Ausgabe Mai 2023')
  })

  it('keeps the list numbers aligned with the markers the prose wrote', () => {
    const text = answerTextForAgent(ANSWER, { citations: CITATIONS, answeredAt: ANSWERED_AT })
    expect(text).toContain('40 m lang sein [1]')
    expect(text).toMatch(/^\[1\] OIB-Richtlinie 2, Ausgabe Mai 2023, Pkt\. 5\.1\.1, S\. 4/m)
    expect(text).toMatch(/^\[2\] OIB-Richtlinie 4, Ausgabe April 2019, Pkt\. 4\.2, S\. 11/m)
    expect(text).toMatch(/^\[3\] Quelle ohne Titel|^\[3\] Untitled source/m)
    expect(text.match(/^## Quellen$/gm)).toHaveLength(1)
  })

  it('drops the metadata it added for an agent that did not ask for citations', async () => {
    const page = await messagesForAgent({ messages: [assistantMessage({ citations: CITATIONS })], nextCursor: null }, 'c1', 'org1')
    expect(page.messages[0]?.metadata).toBeUndefined()
    expect(page.messages[0]?.content).toContain('[1] OIB-Richtlinie 2')
  })
})

const UNNUMBERED_ANSWER =
  'Die Landesbauordnung regelt das.\n\n' +
  '## Quellen\n\n' +
  `- [KB] ${STORED_FILE_NAMES[2]}, p.2\n` +
  `- [KB] ${STORED_FILE_NAMES[2]}, p.5`

const UNNUMBERED_CITATIONS = {
  v: 1,
  sources: [2, 5].map((page) => ({
    kind: 'building_law',
    origin: 'kb',
    title: 'Burgenländische Bauverordnung 2008',
    page,
    file_name: STORED_FILE_NAMES[2],
    citation_key: `${STORED_FILE_NAMES[2]}, p.${page}`,
    content: `[KB] ${STORED_FILE_NAMES[2]}, p.${page}`,
    document_id: `doc:base_corpus:${STORED_FILE_NAMES[2]}`,
    collection: 'base_corpus',
  })),
}

describe('an unnumbered sources section the model wrote, over metadata without [N]', () => {
  const unnumberedDocuments = () =>
    buildCitationModel({ citations: decodeCitations(UNNUMBERED_CITATIONS, ANSWERED_AT) })

  const surfaces: Array<[string, () => string]> = [
    [
      'Word export',
      () =>
        JSON.stringify(
          buildAnswerDocument({ answer: UNNUMBERED_ANSWER, citations: UNNUMBERED_CITATIONS, createdAt: ANSWERED_AT }, german, 'de')
        ),
    ],
    [
      'PDF export',
      () =>
        JSON.stringify(
          documentSections({ markdown: UNNUMBERED_ANSWER, citations: UNNUMBERED_CITATIONS, title: 'Antwort' }).sections
        ),
    ],
    ['plain copy', () => answerMarkdown(UNNUMBERED_ANSWER, undefined, undefined, { documents: unnumberedDocuments(), labels })],
    [
      'answer text for agents',
      () => answerTextForAgent(UNNUMBERED_ANSWER, { citations: UNNUMBERED_CITATIONS, answeredAt: ANSWERED_AT }),
    ],
  ]

  it.each(surfaces)('%s replaces the section and keeps every cited page', (surface, render) => {
    const output = render()
    expectNoStoredName(surface, output)
    expect(output).toContain('Burgenländische Bauverordnung 2008')
    expect(output).toContain('S. 2, 5')
  })
})

const OIB_3 = 'oib-rl-3-2023-text-192f7d863f80.pdf'

const ONE_PAGE_ANSWER =
  'Regelfall ≥ 2,50 m [1]. Höchstens drei Wohnungen ≥ 2,40 m [2]. Dachschrägen über die Hälfte [3].\n\n' +
  '## Quellen\n' +
  `- [1] [KB] ${OIB_3}, p.11\n` +
  `- [2] [KB] ${OIB_3}, p.11\n` +
  `- [3] [KB] ${OIB_3}, p.11`

const ONE_PAGE_CITATIONS = {
  v: 1,
  sources: (['11.2.2', '11.2.3', '11.2.4'] as const).map((clause, index) => ({
    number: index + 1,
    kind: 'building_law',
    lane: 'building_law_oib',
    origin: 'kb',
    title: 'OIB-Richtlinie 3, Ausgabe Mai 2023',
    clause,
    page: 11,
    file_name: OIB_3,
    citation_key: `${OIB_3}, p.11`,
    content: `[KB] ${OIB_3}, p.11`,
    document_id: `doc:base_corpus:${OIB_3}`,
    collection: 'base_corpus',
  })),
}

describe('three clauses cited from one page', () => {
  it('lists each number at the clause its passage quotes, not the first clause of the page', () => {
    const text = answerTextForAgent(ONE_PAGE_ANSWER, { citations: ONE_PAGE_CITATIONS, answeredAt: ANSWERED_AT })

    expect(text).toMatch(/^\[1\] OIB-Richtlinie 3, Ausgabe Mai 2023, Pkt\. 11\.2\.2, S\. 11/m)
    expect(text).toMatch(/^\[2\] OIB-Richtlinie 3, Ausgabe Mai 2023, Pkt\. 11\.2\.3, S\. 11/m)
    expect(text).toMatch(/^\[3\] OIB-Richtlinie 3, Ausgabe Mai 2023, Pkt\. 11\.2\.4, S\. 11/m)
  })

  it('gives an agent asking over MCP one source per clause', () => {
    const evidence = answerEvidence(
      { metadata: { citations: ONE_PAGE_CITATIONS }, createdAt: ANSWERED_AT },
      { conversationId: 'c1', projectId: null }
    )

    expect(evidence.sources?.map(({ page, clause }) => [page, clause])).toEqual([
      [11, '11.2.2'],
      [11, '11.2.3'],
      [11, '11.2.4'],
    ])
  })
})

describe('an answer stored without metadata', () => {
  it('keeps the lines the model wrote, the only sources it has', () => {
    expect(answerTextForAgent(ANSWER)).toContain('[1] [KB] oib-rl-2-2023-text-80c174ce27a0.pdf, p.4')
    expect(answerMarkdown(ANSWER, undefined, undefined, { documents: [], labels })).toContain('## Quellen')
    expect(storedSourceList(undefined, ANSWERED_AT, labels)).toEqual([])
  })
})

describe('sourceListEntries', () => {
  it('labels an untitled source from its edition record, then as untitled, never by its file name', () => {
    const entries = sourceListEntries(documents(), { ...labels, now: ANSWERED_AT })
    expect(entries.map((entry) => entry.number)).toEqual([1, 2, 3])
    expect(entries[2]?.label).toMatch(/^Quelle ohne Titel, S\. 2/)
  })

  it('shows the start of a file name that is only a hash, so the person finds the file', () => {
    const cited = { v: 1, sources: [{ number: 1, file_name: '1f62109e63909745b0d5364047f9cbb1.jpg', content: '1f62109e63909745b0d5364047f9cbb1.jpg' }] }
    const docs = buildCitationModel({ citations: decodeCitations(cited, ANSWERED_AT) })

    expect(sourceListEntries(docs, { ...labels, now: ANSWERED_AT })[0]?.label).toMatch(/^Quelle ohne Titel \(1f62109e….jpg\)/)
  })

  it('lists every number of a passage the answer cited twice', () => {
    const first = CITATIONS.sources[0]!
    const merged = { v: 1, sources: [first, { ...first, number: 2 }] }
    const docs = buildCitationModel({ citations: decodeCitations(merged, ANSWERED_AT) })

    expect(docs[0]?.loci).toHaveLength(1)
    expect(sourceListEntries(docs, { ...labels, now: ANSWERED_AT }).map((entry) => entry.number)).toEqual([1, 2])
  })
})
