import type { AnswerMessage } from './answer-places'
import type { AnswerCard, LookCountData } from './schemas'

type LookCard = Extract<AnswerCard, { type: 'look' }>
type LookItem = LookCard['items'][number]

export const lookItem = (over: Partial<LookItem> = {}): LookItem => ({
  frame: 'page',
  image_index: null,
  label: null,
  letter: null,
  origin: 'look',
  page: 1,
  point: null,
  question: null,
  reading: null,
  region: null,
  revision_id: null,
  scope: 'region',
  where: null,
  ...over,
})

export const lookCard = (
  documentId: string,
  items: LookItem[],
  counts?: ReadonlyArray<Pick<LookCountData, 'page' | 'rings' | 'revision_id'> & Partial<LookCountData>>
): LookCard => ({ type: 'look', document: { id: documentId, name: 'plan.pdf', shelf: 'stored' }, items, ...(counts ? { counts } : {}) }) as LookCard

export const answerMessage = (
  id: string,
  cards: AnswerCard[],
  role: 'user' | 'assistant' = 'assistant',
  timestamp = new Date('2026-12-11T09:00:00Z')
): AnswerMessage & { role: 'user' | 'assistant'; content: string; cards: AnswerCard[] } => ({
  id,
  role,
  content: 'Die Tür :place[A] schlägt in den Fluchtweg.',
  timestamp,
  cards,
})
