import { z } from 'zod'
import { ANNOTATION_KINDS } from './types'
import { SITE_PHOTO_VERDICTS } from './site-photo-verdicts'

export { SITE_PHOTO_VERDICTS, type SitePhotoVerdict } from './site-photo-verdicts'

export const SITE_PHOTO_OUTCOMES = ['checked', 'partly', 'failed', 'unreadable', 'never'] as const
export type SitePhotoOutcome = (typeof SITE_PHOTO_OUTCOMES)[number]

export const MAX_SITE_PHOTO_MARKS = 96

const share = z.number().min(0).max(1)

export const backendSitePhotoSchema = z.object({
  marks: z.array(
    z.object({
      id: z.string(),
      concerns: share,
      verdict: z.enum(SITE_PHOTO_VERDICTS),
      sure: share.nullable(),
    }),
  ),
  asked: z.number().int().min(0),
  decided: z.boolean(),
  withheld: z.array(z.string()),
  unread: z.array(z.string()),
  photo_unread: z.boolean(),
})
export type BackendSitePhoto = z.infer<typeof backendSitePhotoSchema>

export const sitePhotoMarkSchema = z.object({
  annotationId: z.string(),
  documentId: z.string(),
  documentName: z.string(),
  number: z.number().int(),
  kind: z.enum(ANNOTATION_KINDS),
  body: z.string(),
  page: z.number().int(),
  verdict: z.enum(SITE_PHOTO_VERDICTS),
  dismissed: z.boolean(),
  open: z.boolean(),
  proposal: z.literal('resolve').nullable(),
  canEdit: z.boolean(),
})
export type SitePhotoMark = z.infer<typeof sitePhotoMarkSchema>

export const sitePhotoCheckSchema = z.object({
  photoId: z.string(),
  outcome: z.enum(SITE_PHOTO_OUTCOMES),
  marks: z.array(sitePhotoMarkSchema),
  asked: z.number().int().min(0),
  more: z.boolean(),
  leftOut: z.number().int().min(0),
  checkedAt: z.string().nullable(),
})
export type SitePhotoCheck = z.infer<typeof sitePhotoCheckSchema>

export const SITE_PHOTO_DECISIONS = ['close', 'not_yet'] as const
export type SitePhotoDecision = (typeof SITE_PHOTO_DECISIONS)[number]

export const sitePhotoDecisionRequestSchema = z
  .object({ decision: z.enum(SITE_PHOTO_DECISIONS) })
  .strict()
export type SitePhotoDecisionRequest = z.infer<typeof sitePhotoDecisionRequestSchema>
