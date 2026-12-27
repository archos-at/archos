import { base, ANNA, JAKOB, ME, reply } from '../annotations/fixtures'
import type { Passage } from '@/lib/annotations/passage-wire'
import type { AnnotationView } from '@/lib/annotations/types'

const PAGE_ID = '00000000-0000-4000-8000-000000000010'

export interface StoredDiscussion {
  marks: AnnotationView[]
}

const onWords = (number: number, exact: string, body: string, more: Partial<AnnotationView> = {}): AnnotationView => ({
  ...base,
  id: `mark-${number}`,
  number,
  documentId: PAGE_ID,
  shape: 'point',
  x: 0.5,
  y: 0.5,
  kind: 'defect',
  anchor: 'passage',
  passage: { exact, prefix: '', suffix: '' },
  body,
  mentions: [],
  replies: [],
  canEdit: true,
  ...more,
})

export const DISCUSSION: StoredDiscussion = {
  marks: [
    onWords(1, 'noch nicht freigegeben', 'Hat die Behörde schon geantwortet?', {
      kind: 'question',
      createdBy: ANNA.userId,
      createdByName: ANNA.name,
      replies: [reply('mark-1', JAKOB, 40, 'Termin am Dienstag, ich sage danach Bescheid.')],
    }),
    onWords(2, 'sieben Wochen Rohbauzeit', 'Woher kommt die Zahl?'),
    onWords(3, 'Leichtere Gründung', 'Bodengutachten abwarten.', { status: 'resolved' }),
    onWords(4, 'Die Tiefgarage entfällt.', 'Steht das irgendwo?'),
  ],
}

export function annotationAnswer(path: string, method: string, stored: StoredDiscussion, body: string): unknown {
  if (path !== `/api/documents/${PAGE_ID}/annotations`) return null
  if (method !== 'POST') return { annotations: stored.marks, canAnnotate: true }
  const asked = JSON.parse(body) as { body: string; passage: Passage }
  const annotation = onWords(stored.marks.length + 1, asked.passage.exact, asked.body, { passage: asked.passage, createdBy: ME.userId, createdByName: ME.name })
  stored.marks = [...stored.marks, annotation]
  return { annotation }
}
