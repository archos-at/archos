import type { ChatMessage, CitationSource } from '@/features/chat/types'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { passageRegion, SAMPLE_SOURCES, type SampleSource } from './sourced-files'

const ASKED_AT = new Date('2026-12-08T10:02:00+01:00')
const ANSWERED_AT = new Date('2026-12-08T10:02:41+01:00')

type Signal = 'law' | 'project' | 'office'

interface ReadSource {
  signal: Signal
  lane: string
  laneLabel: string
  file: SampleSource
  number?: number
}

const law = { signal: 'law', lane: 'building_law_oib', laneLabel: 'OIB-Richtlinie' } as const
const project = { signal: 'project', lane: 'project', laneLabel: 'Projektwissen' } as const
const office = { signal: 'office', lane: 'office', laneLabel: 'Bürobibliothek' } as const

const READ: readonly ReadSource[] = [
  { ...law, file: SAMPLE_SOURCES.hygiene, number: 1 },
  { ...project, file: SAMPLE_SOURCES.minutes, number: 2 },
  { ...project, file: SAMPLE_SOURCES.fireSafety },
  { ...project, file: SAMPLE_SOURCES.permit, number: 3 },
  { ...project, file: SAMPLE_SOURCES.programme, number: 4 },
  { ...office, file: SAMPLE_SOURCES.schedule },
  { ...office, file: SAMPLE_SOURCES.reference, number: 5 },
  { ...project, file: SAMPLE_SOURCES.mail },
]

const lanesOf = (sources: readonly ReadSource[]): NonNullable<StoredThinkingStep['traceLanes']> =>
  [law, project, office].flatMap(({ signal, lane, laneLabel }) => {
    const found = sources.filter((source) => source.lane === lane)
    if (found.length === 0) return []
    return [
      {
        key: lane,
        label: laneLabel,
        hitCount: found.length,
        signal,
        sources: found.flatMap(({ file }) => file.passages.map(({ page }) => ({ name: file.fileName, detail: `p.${page}` }))),
      },
    ]
  })

const readingStep = (count: number, isComplete: boolean): StoredThinkingStep => ({
  id: 'sources-read',
  userMessageId: 'ws-sq',
  kind: 'sources',
  tool: 'knowledge_search',
  isComplete,
  timestamp: ASKED_AT.toISOString(),
  traceLanes: lanesOf(READ.slice(0, count)),
})

const searchStep = (index: number, query: string, isComplete: boolean): StoredThinkingStep => ({
  id: `status:retrieval:${index}`,
  userMessageId: 'ws-sq',
  kind: 'retrieval',
  round: index,
  turnEvent: { key: 'status.retrieval.withQuery', values: { corpus: 'knowledge', query }, tools: ['knowledge_search'] },
  isComplete,
  timestamp: ASKED_AT.toISOString(),
})

export const READ_COUNT = READ.length

export const stepsAfter = (count: number, isComplete: boolean): StoredThinkingStep[] => [
  searchStep(0, 'Abluft Küche über Dach', isComplete || count > 3),
  ...(count > 3 ? [searchStep(1, 'Cafeteria Sitzplätze und Ausgabe', isComplete)] : []),
  ...(count > 0 ? [readingStep(count, isComplete)] : []),
]

const CITATIONS: CitationSource[] = READ.flatMap(({ number, signal, lane, laneLabel, file }) =>
  number === undefined
    ? []
    : file.passages.map((passage) => ({
        id: `ws-s-${number}-${passage.page}`,
        content: `[KB] ${file.fileName}, p.${passage.page}`,
        citationKey: `${file.fileName}, p.${passage.page}`,
        fileName: file.fileName,
        origin: 'kb' as const,
        timestamp: ANSWERED_AT,
        kind: signal === 'law' ? ('building_law' as const) : signal,
        lane,
        laneLabel,
        page: passage.page,
        number,
        snippet: passage.words.join(' '),
        regions: [passageRegion(passage)],
        isCited: true,
      })),
)

export const SOURCED_QUESTION: ChatMessage = {
  id: 'ws-sq',
  role: 'user',
  messageType: 'user',
  content: 'Ich habe morgen den Termin mit dem Küchenplaner zur Cafeteria. Was muss dort entschieden werden?',
  timestamp: ASKED_AT,
}

export const SOURCED_ANSWER = `Drei Punkte sind offen:

- **Abluft:** Sie muss über Dach geführt werden [1], die Baubewilligung verlangt dafür einen eigenen Schacht [3]. Lage und Querschnitt fehlen noch.
- **Ausgabe:** Im letzten Jour fixe blieb offen, ob sie an der Süd- oder an der Ostseite liegt [2]. Beim Schulbau hat sich die Trennung von Ausgabe und Rückgabe bewährt [5].
- **Sitzplätze:** Das Raumprogramm nennt 80 Plätze [4], im Protokoll stehen 60 [2].`

export const sourcedAnswer = (content: string, settled: boolean): ChatMessage => ({
  id: 'ws-sa',
  role: 'assistant',
  messageType: 'agent_response',
  content,
  timestamp: ANSWERED_AT,
  ...(settled ? { citations: CITATIONS } : { isStreaming: true }),
})
