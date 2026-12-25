import { z } from 'zod'
import { request, type AnnotationFetch } from '@/lib/annotations/client'
import {
  answeredDecisionsSchema,
  decisionDetailSchema,
  decisionListSchema,
  decisionFoldersSchema,
  decisionSuggestionSchema,
  decisionViewSchema,
  type AnswerDecisionsRequest,
  type AnsweredDecisions,
  type CorrectDecisionRequest,
  type DecideQuestionRequest,
  type DecisionDetail,
  type DecisionList,
  type DecisionFolders,
  type DecisionSuggestion,
  type DecisionView,
  type ListDecisionsQuery,
  type RecordDecisionRequest,
  type RemindDecisionRequest,
  type RenameDecisionFolderRequest,
  type SetAttachedRequest,
  type SetReplacedRequest,
} from './wire'

const run: AnnotationFetch = (path, init) => fetch(path, init)
const decisionsPath = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/decisions`
const decisionPath = (projectId: string, decisionId: string) => `${decisionsPath(projectId)}/${encodeURIComponent(decisionId)}`
const sending = (method: 'POST' | 'PATCH' | 'PUT', body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
const written = (value: unknown): DecisionView => z.object({ decision: decisionViewSchema }).parse(value).decision

export function readDecisions(projectId: string, query: Partial<ListDecisionsQuery> = {}): Promise<DecisionList> {
  const search = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]])))
  return request(run, `${decisionsPath(projectId)}?${search}`, { method: 'GET' }, (value) => decisionListSchema.parse(value))
}

export const readDecision = (projectId: string, decisionId: string): Promise<DecisionDetail> =>
  request(run, decisionPath(projectId, decisionId), { method: 'GET' }, (value) => decisionDetailSchema.parse(value))

export const recordDecision = (projectId: string, input: RecordDecisionRequest): Promise<DecisionView> =>
  request(run, decisionsPath(projectId), sending('POST', input), written)

export const correctDecision = (projectId: string, decisionId: string, input: CorrectDecisionRequest): Promise<DecisionView> =>
  request(run, decisionPath(projectId, decisionId), sending('PATCH', input), written)

export const decideQuestion = (projectId: string, decisionId: string, input: DecideQuestionRequest): Promise<DecisionView> =>
  request(run, `${decisionPath(projectId, decisionId)}/decide`, sending('POST', input), written)

export const setReplacedDecisions = (projectId: string, decisionId: string, input: SetReplacedRequest): Promise<DecisionView> =>
  request(run, `${decisionPath(projectId, decisionId)}/replaces`, sending('PUT', input), written)

export const setDecisionAttachments = (projectId: string, decisionId: string, input: SetAttachedRequest): Promise<DecisionView> =>
  request(run, `${decisionPath(projectId, decisionId)}/attachments`, sending('POST', input), written)

export const answerDecisions = (projectId: string, input: AnswerDecisionsRequest): Promise<AnsweredDecisions> =>
  request(run, `${decisionsPath(projectId)}/answers`, sending('POST', input), (value) => answeredDecisionsSchema.parse(value))

export const takeBackConfirmation = (projectId: string, { id, revision }: Pick<DecisionView, 'id' | 'revision'>): Promise<AnsweredDecisions> =>
  answerDecisions(projectId, { answers: [{ decisionId: id, revision, answer: 'take_back' }] })

export const sayOutdated = (projectId: string, { id, revision }: Pick<DecisionView, 'id' | 'revision'>, replacedBy?: string): Promise<AnsweredDecisions> =>
  answerDecisions(projectId, { answers: [{ decisionId: id, revision, answer: 'outdated', replacedBy }] })

export const sayUnsure = (projectId: string, { id, revision }: Pick<DecisionView, 'id' | 'revision'>): Promise<AnsweredDecisions> =>
  answerDecisions(projectId, { answers: [{ decisionId: id, revision, answer: 'unsure' }] })

export const sayOver = (projectId: string, { id, revision }: Pick<DecisionView, 'id' | 'revision'>, note?: string): Promise<AnsweredDecisions> =>
  answerDecisions(projectId, { answers: [{ decisionId: id, revision, answer: 'says_over', note }] })

export const sayStillHolds = (projectId: string, { id, revision }: Pick<DecisionView, 'id' | 'revision'>): Promise<AnsweredDecisions> =>
  answerDecisions(projectId, { answers: [{ decisionId: id, revision, answer: 'still_holds' }] })

/** What already holds for the same matter as a sentence somebody is about to record. */
export const holdingNear = (projectId: string, given: { nearTo: string; folder?: string }): Promise<DecisionView[]> =>
  readDecisions(projectId, given).then(({ decisions }) => decisions)

/** A folder and what may no longer hold beside a sentence somebody is typing: a hint, empty where no model answers. */
export const suggestFor = (projectId: string, statement: string, signal?: AbortSignal): Promise<DecisionSuggestion> =>
  request(run, `${decisionsPath(projectId)}/suggestion`, { ...sending('POST', { statement }), signal }, (value) => decisionSuggestionSchema.parse(value))

export const readDecisionFolders = (projectId: string): Promise<DecisionFolders> =>
  request(run, `${decisionsPath(projectId)}/folders`, { method: 'GET' }, (value) => decisionFoldersSchema.parse(value))

/** Answers how many of the decisions this person reads moved; each has a new `revision` then. */
export const renameDecisionFolder = (projectId: string, input: RenameDecisionFolderRequest): Promise<number> =>
  request(run, `${decisionsPath(projectId)}/folders`, sending('PATCH', input), (value) => z.object({ moved: z.number() }).parse(value).moved)

/** Asks the person it waits for again; `may.remind` says whether that is possible today. */
export const remindOfDecision = (decisionId: string, input: RemindDecisionRequest = {}): Promise<void> =>
  request(run, `/api/inbox/waiting/${encodeURIComponent(decisionId)}/remind`, sending('POST', input), () => undefined)
