import { z } from 'zod'

export const SITE_PHOTO_VERDICTS = ['fixed', 'still', 'unclear'] as const
export type SitePhotoVerdict = (typeof SITE_PHOTO_VERDICTS)[number]

export const SITE_PHOTO_CHECKER_KINDS = ['person', 'agent', 'upload'] as const
export type SitePhotoCheckerKind = (typeof SITE_PHOTO_CHECKER_KINDS)[number]

export const markSitePhotoViewSchema = z.object({
  documentId: z.string(),
  name: z.string(),
  verdict: z.enum(SITE_PHOTO_VERDICTS),
  checkedAt: z.string(),
  takenAt: z.string(),
  dismissed: z.boolean(),
})
export type MarkSitePhotoView = z.infer<typeof markSitePhotoViewSchema>

export function sitePhotoProposalOf(mark: {
  status: string
  canEdit: boolean
  sitePhotos?: readonly MarkSitePhotoView[]
}): MarkSitePhotoView | null {
  if (mark.status !== 'open' || !mark.canEdit) return null
  const newest = (mark.sitePhotos ?? []).reduce<MarkSitePhotoView | null>(
    (latest, photo) => (latest === null || photo.takenAt > latest.takenAt ? photo : latest),
    null
  )
  return newest && newest.verdict === 'fixed' && !newest.dismissed ? newest : null
}
