import { http, HttpResponse } from 'msw'
import { buildCitationModel, type CitedDocument } from '../citations'
import type { CitationSource } from '../../types'
import type { KeptAnswer } from './answer-page'

export const PLAN_ID = '0f8fad5b-d9cb-469f-a165-70867728950e'

export const citedSource = (over: Partial<CitationSource> & { id: string }): CitationSource => ({
  content: '',
  timestamp: new Date('2026-08-18T09:00:00Z'),
  isCited: true,
  ...over,
})

export const law = citedSource({ id: 'law', title: 'Bauordnung § 87', url: 'https://example.org/bauordnung', kind: 'building_law', origin: 'ris', number: 2 })

export const plan = citedSource({
  id: 'plan',
  title: 'Brandschutzkonzept',
  fileName: 'Brandschutzkonzept.pdf',
  storedDocumentId: PLAN_ID,
  shelf: 'project',
  kind: 'project',
  origin: 'kb',
  page: 4,
  content: '',
  snippet: 'Die nutzbare Breite beträgt 1,20 m.',
  number: 1,
})

export const citedDocuments = (...citations: CitationSource[]): CitedDocument[] => buildCitationModel({ citations })

export const keptAnswer = (over: Partial<KeptAnswer> = {}): KeptAnswer => ({
  question: 'Wie breit muss die Fluchttreppe sein?',
  body: 'Die Treppe braucht 1,20 m [1].',
  documents: [],
  sourceLabels: { heading: 'Quellen', untitled: 'Quelle ohne Titel' },
  place: { conversationId: 'chat-1', projectId: 'proj-1' },
  ...over,
})

/** What the workspace answers when an answer's sources are looked up: one plan in the project. */
export const sourceRoutes = () => [
  http.post('/api/documents/by-id', async ({ request }) => {
    const { ids, projectId } = (await request.json()) as { ids: string[]; projectId?: string }
    const row = { id: PLAN_ID, filename: 'Brandschutzkonzept.pdf', contentType: 'application/pdf', status: 'completed', createdAt: '2026-08-01T00:00:00.000Z' }
    return HttpResponse.json({ documents: projectId && ids.includes(PLAN_ID) ? [row] : [] })
  }),
  http.post('/api/documents/by-name', () => HttpResponse.json({ documents: [] })),
  http.get('/api/session/documents', () => HttpResponse.json({ documents: [] })),
  http.get('/api/knowledge-base', () => HttpResponse.json({ files: [] })),
]
