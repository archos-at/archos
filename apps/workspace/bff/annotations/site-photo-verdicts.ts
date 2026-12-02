import { z } from 'zod'

export const SITE_PHOTO_VERDICTS = ['fixed', 'still', 'unclear'] as const
export type SitePhotoVerdict = (typeof SITE_PHOTO_VERDICTS)[number]

export const SITE_PHOTO_CHECKER_KINDS = ['person', 'agent'] as const
export type SitePhotoCheckerKind = (typeof SITE_PHOTO_CHECKER_KINDS)[number]

export const markSitePhotoViewSchema = z.object({
  documentId: z.string(),
  name: z.string(),
  verdict: z.enum(SITE_PHOTO_VERDICTS),
  checkedAt: z.string(),
})
export type MarkSitePhotoView = z.infer<typeof markSitePhotoViewSchema>
