import type { ChatMessage, CitationSource } from '@/features/chat/types'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'

const ASKED_AT = new Date('2026-12-08T10:02:00+01:00')
const ANSWERED_AT = new Date('2026-12-08T10:02:41+01:00')

type Signal = 'law' | 'project' | 'office'

interface ReadSource {
  signal: Signal
  lane: string
  laneLabel: string
  fileName: string
  title: string
  pages: readonly number[]
  number?: number
}

const law = { signal: 'law', lane: 'building_law_oib', laneLabel: 'OIB-Richtlinie' } as const
const project = { signal: 'project', lane: 'project', laneLabel: 'Projektwissen' } as const
const office = { signal: 'office', lane: 'office', laneLabel: 'Bürobibliothek' } as const

const READ: readonly ReadSource[] = [
  { ...law, fileName: 'OIB-RL_3_Ausgabe_Mai_2023.pdf', title: 'OIB-Richtlinie 3', pages: [10], number: 1 },
  { ...project, fileName: 'Protokoll_14_Jour_fixe_Kueche.pdf', title: 'Protokoll 14, Jour fixe Küche', pages: [1, 2], number: 2 },
  { ...project, fileName: 'Brandschutzkonzept_Entwurf.pdf', title: 'Brandschutzkonzept, Entwurf', pages: [7] },
  { ...project, fileName: 'Baubewilligung_Auszug.pdf', title: 'Baubewilligung, Auszug', pages: [3], number: 3 },
  { ...project, fileName: 'Raumprogramm_2024-118.pdf', title: 'Raumprogramm 2024-118', pages: [6], number: 4 },
  { ...office, fileName: 'Terminplan_KW_48.pdf', title: 'Terminplan KW 48', pages: [1] },
  { ...office, fileName: 'Schulbau_Kueche_Referenz.pdf', title: 'Schulbau, Küche und Ausgabe', pages: [3], number: 5 },
  { ...project, fileName: 'Mail_Kuechenplaner_1911.pdf', title: 'Mail Küchenplaner, 19.11.', pages: [1] },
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
        sources: found.flatMap(({ fileName, pages }) => pages.map((page) => ({ name: fileName, detail: `p.${page}` }))),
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

const CITATIONS: CitationSource[] = READ.flatMap(({ number, signal, lane, laneLabel, fileName, title, pages }) =>
  number === undefined
    ? []
    : pages.map((page) => ({
        id: `ws-s-${number}-${page}`,
        content: `[KB] ${fileName}, p.${page}`,
        citationKey: `${fileName}, p.${page}`,
        fileName,
        title,
        origin: 'kb' as const,
        timestamp: ANSWERED_AT,
        kind: signal === 'law' ? ('building_law' as const) : signal,
        lane,
        laneLabel,
        page,
        number,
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
