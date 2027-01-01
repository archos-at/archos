import { z } from 'zod'
import type { CadStateOccasion } from './piece'
import { CAD_STATE_OCCASIONS, MAX_PIECE_BYTES, cadStateList, contentHash } from './piece'

export const PIECES_PER_REQUEST = 200
export const HASHES_PER_REQUEST = 5000
export const MESSAGE_LENGTH = 300

const projectKey = z.string().regex(/^[0-9a-f]{64}$/)

export const cadPiecesWantedSchema = z.strictObject({ projectKey, hashes: z.array(contentHash).min(1).max(HASHES_PER_REQUEST) })

/** Each piece as the text its hash was taken from: the server takes it again instead of believing it. */
export const cadPiecesSchema = z.strictObject({
  projectKey,
  pieces: z.array(z.string().min(2).max(MAX_PIECE_BYTES)).min(1).max(PIECES_PER_REQUEST),
})

export const cadStateSchema = z.strictObject({
  projectKey,
  frame: z.string().max(6_000_000),
  elements: cadStateList,
  occasion: z.enum(CAD_STATE_OCCASIONS),
  message: z.string().trim().max(MESSAGE_LENGTH).nullable().default(null),
  fileAgeSeconds: z.number().nullable().default(null),
})
export type CadStateSent = z.output<typeof cadStateSchema>

export type CadStateAnswer =
  | { status: 'kept' | 'unchanged' | 'older'; contentHash: string }
  | { status: 'missing'; missing: string[] }

export interface ModelCopyMoment {
  at: string
  by: string | null
}

export type ModelCopying =
  | { kind: 'on'; since: string }
  | { kind: 'paused'; since: string; by: string | null }
  | { kind: 'office-off' }
  | { kind: 'not-sent' }

export const isSentHere = (copying: ModelCopying): copying is Extract<ModelCopying, { kind: 'on' | 'paused' }> => copying.kind === 'on' || copying.kind === 'paused'

export type ModelAnswers =
  | { kind: 'newest' }
  | { kind: 'earlier'; at: string; by: string | null; newer: 'reading' | 'failed' }
  | { kind: 'by-hand'; at: string; by: string | null }
  | { kind: 'not-read' }

/** How the copy of a model stands in its project, worked out once on the server for every place that tells it. */
export interface ModelCopyStanding {
  newest: ModelCopyMoment | null
  copying: ModelCopying
  answers: ModelAnswers
}

export const heldSince = ({ newest, answers }: ModelCopyStanding): string | null => (answers.kind === 'by-hand' ? answers.at : (newest?.at ?? null))

export const followsOpenModel = ({ newest, answers }: ModelCopyStanding): boolean => newest !== null && answers.kind !== 'by-hand'

export interface CadSharedModelView {
  id: string
  name: string
  documentId: string | null
  standing: ModelCopyStanding
  /** Whether the newest state is what the reader has open now; null when they have not got it open. */
  current: boolean | null
}

export interface FiledModel {
  name: string
  documentId: string
  standing: ModelCopyStanding
}

export const newestFiled = (models: readonly CadSharedModelView[]): FiledModel | null =>
  models
    .flatMap(({ name, documentId, standing }) => (documentId && standing.newest ? [{ name, documentId, standing }] : []))
    .sort((one, other) => (other.standing.newest?.at ?? '').localeCompare(one.standing.newest?.at ?? ''))[0] ?? null

export interface CadStateView {
  id: string
  versionId: string | null
  at: string
  by: string | null
  occasion: CadStateOccasion
  message: string | null
}
