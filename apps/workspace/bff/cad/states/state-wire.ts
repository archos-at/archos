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
})
export type CadStateSent = z.output<typeof cadStateSchema>

export type CadStateAnswer =
  | { status: 'kept' | 'unchanged' | 'older'; contentHash: string }
  | { status: 'missing'; missing: string[] }

export const CAD_SHARING = ['on', 'paused', 'off'] as const
export type CadSharing = (typeof CAD_SHARING)[number]

export const sharingOf = (officeCopies: boolean, pausedAt: Date | null): CadSharing =>
  officeCopies ? (pausedAt ? 'paused' : 'on') : 'off'

/** The version of a model that came by itself last, and whether another one follows it. */
export interface CopyStand {
  at: string
  by: string | null
  sharing: CadSharing
  switchedOff: { at: string; by: string | null } | null
}

export interface CadSharedModelView {
  id: string
  name: string
  documentId: string | null
  sharing: CadSharing
  newest: { at: string; by: string | null; message: string | null } | null
  switchedOff: CopyStand['switchedOff']
  /** Whether the newest state is what the reader has open now; null when they have not got it open. */
  current: boolean | null
  fileShowsNewest: boolean
}

export interface FiledModel extends CopyStand {
  name: string
  documentId: string
}

export const newestFiled = (models: readonly CadSharedModelView[]): FiledModel | null =>
  models
    .flatMap(({ name, documentId, newest, sharing, switchedOff }) =>
      documentId && newest ? [{ name, documentId, at: newest.at, by: newest.by, sharing, switchedOff }] : []
    )
    .sort((one, other) => other.at.localeCompare(one.at))[0] ?? null

export interface CadStateView {
  id: string
  versionId: string | null
  at: string
  by: string | null
  occasion: CadStateOccasion
  message: string | null
}
