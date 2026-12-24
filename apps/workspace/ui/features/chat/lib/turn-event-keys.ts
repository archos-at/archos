import { modernizeTurnEventKey } from '@/lib/conversations/legacy-turn-event'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { TOOL_STATUS_KEYS } from '@/shared/agent-tools.generated'
import { nameForPerson } from './document-names'
import { fileFormatNoun } from './file-format'

export const OPEN_WORK_STATUS = 'status.documents.openWork'

export const TURN_EVENT_KEYS: Record<string, string> = {
  ...Object.fromEntries(TOOL_STATUS_KEYS.map((key) => [key, 'thinking.turnStatus.'])),
  'status.documents.officeShelf': 'thinking.turnStatus.',
  'status.documents.project': 'thinking.turnStatus.',
  'status.documents.session': 'thinking.turnStatus.',
  'status.documents.several': 'thinking.turnStatus.',
  [OPEN_WORK_STATUS]: 'thinking.turnStatus.',
  'status.documents.waiting': 'thinking.turnStatus.',
  'status.retrieval.withQuery': 'thinking.turnStatus.',
  'status.retrieval.plain': 'thinking.turnStatus.',
  'status.retrieval.clause': 'thinking.turnStatus.',
  'status.retrieval.page': 'thinking.turnStatus.',
  'status.retrieval.read': 'thinking.turnStatus.',
  'status.retrieval.requery': 'thinking.turnStatus.',
  'status.action.card': 'thinking.turnStatus.',
  'status.action.fileMake': 'thinking.turnStatus.',
  'status.action.filesMake': 'thinking.turnStatus.',
  'status.action.fileEdit': 'thinking.turnStatus.',
  'status.action.fileCheck': 'thinking.turnStatus.',
  'status.action.fileRetry': 'thinking.turnStatus.',
  'status.action.calculation': 'thinking.turnStatus.',
  'status.action.remember': 'thinking.turnStatus.',
  'status.action.taskCreated': 'thinking.turnStatus.',
  'status.action.draftFiled': 'thinking.turnStatus.',
  'status.action.annotationsSet': 'thinking.turnStatus.',
  'status.action.annotationsPropose': 'thinking.turnStatus.',
  'status.action.annotationsUpdate': 'thinking.turnStatus.',
  'status.action.annotationsDelete': 'thinking.turnStatus.',
  'status.action.annotationsReply': 'thinking.turnStatus.',
  'status.action.openModelRead': 'thinking.turnStatus.',
  'status.action.openModelShow': 'thinking.turnStatus.',
  'status.action.openModelCheck': 'thinking.turnStatus.',
  'status.action.openModelPreview': 'thinking.turnStatus.',
  'status.action.deepResearch': 'thinking.turnStatus.',
  'status.synthesis': 'thinking.turnStatus.',
  'status.citations': 'thinking.turnStatus.',
  'status.repair': 'thinking.turnStatus.',
  'status.escalation': 'thinking.turnStatus.',
  'skill.activated': 'thinking.',
}

export const FOLD_EVENT_KEYS: Record<string, string> = {
  'status.steer.received': 'thinking.turnStatus.',
  'status.steer.applied': 'thinking.turnStatus.',
}

const FORMAT_KEYS = new Set(['status.action.fileMake', 'status.action.fileRetry'])

const CORPUS_KEYS = new Set(['status.retrieval.withQuery', 'status.retrieval.plain'])

const DOCUMENT_KEYS = new Set(['status.retrieval.page', 'status.retrieval.clause'])

const UNNAMED_READ_KEY = 'status.retrieval.read'

const CORPUS_IDS = new Set(['knowledge', 'ris', 'web', 'documents', 'ifc', 'otherProjects'])

export type StepEventTranslator = (
  key: string,
  vars?: Record<string, string | number>
) => string

const corpusPhrase = (raw: string, t: StepEventTranslator): string | null => {
  const named = raw
    .split(',')
    .map((id) => id.trim())
    .filter((id) => CORPUS_IDS.has(id))
    .map((id) => t(`thinking.turnStatus.corpus.${id}`))
  if (named.length === 0) return null
  return named.join(t('thinking.turnStatus.corpusJoin'))
}

export const renderTurnEventKey = (
  storedKey: string,
  values: Record<string, string> | undefined,
  t: StepEventTranslator
): string | null => {
  const modern = modernizeTurnEventKey(storedKey)
  const document = DOCUMENT_KEYS.has(modern) ? nameForPerson(values?.document) : undefined
  const key = document === null ? UNNAMED_READ_KEY : modern
  const prefix = TURN_EVENT_KEYS[key] ?? FOLD_EVENT_KEYS[key]
  if (prefix === undefined) return null

  const vars: Record<string, string> = { ...(values ?? {}), ...(document ? { document } : {}) }
  if (CORPUS_KEYS.has(key)) {
    const phrase = corpusPhrase(vars.corpus ?? '', t)
    if (!phrase) return null
    vars.corpus = phrase
  }
  if (FORMAT_KEYS.has(key)) vars.format = fileFormatNoun(vars.format ?? '', t)

  const rendered = t(`${prefix}${key}`, vars).trim()
  return rendered && rendered !== `${prefix}${key}` ? rendered : null
}

const SEARCH_KEY = 'status.retrieval.withQuery'
const CLIPPED = '…'
const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** A search's query, only when the backend kept it whole and it is not the asker's own question
 *  (`null`: the question is unknown, so the query is never quoted). */
const searchedQuery = (step: Pick<StoredThinkingStep, 'turnEvent'>, question: string | null): string | undefined => {
  if (question === null) return undefined
  if (!step.turnEvent || modernizeTurnEventKey(step.turnEvent.key) !== SEARCH_KEY) return undefined
  const query = step.turnEvent.values?.query?.trim()
  if (!query || query.endsWith(CLIPPED) || words(query) === words(question)) return undefined
  return query
}

export const stepEventLiveText = (
  step: Pick<StoredThinkingStep, 'turnEvent'>,
  t: StepEventTranslator,
  question: string | null = null
): string | null => {
  const query = searchedQuery(step, question)
  if (query) return t('thinking.turnStatus.status.retrieval.query', { query })
  return step.turnEvent ? renderTurnEventKey(step.turnEvent.key, step.turnEvent.values, t) : null
}
