'use client'

import { Camera } from 'lucide-react'
import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { sitePhotoProposalOf } from '@/lib/annotations/site-photo-verdicts'
import type { SitePhotoDecision } from '@/lib/annotations/site-photo-wire'
import type { AnnotationView } from '@/lib/annotations/types'

export function SitePhotoLines({
  annotation,
  busy,
  onDecide,
}: {
  annotation: AnnotationView
  busy: boolean
  /** The newest photo looks fixed: "Close it" resolves the item, "Not yet" keeps it open and quiets the photo (v1). */
  onDecide: (decision: SitePhotoDecision, photoId: string) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const photos = annotation.sitePhotos ?? []
  if (photos.length === 0) return null
  const proposal = sitePhotoProposalOf(annotation)
  return (
    <div className="text-muted-foreground ml-8.5 flex flex-col gap-1.5 text-[11px]" data-testid="thread-site-photos">
      {photos.map((photo) => (
        <p key={photo.documentId} className="flex items-start gap-1.5" data-testid="thread-site-photo" data-verdict={photo.verdict}>
          <Camera className="mt-px size-3 shrink-0" aria-hidden />
          <span className="min-w-0">
            {t('sitePhoto.evidence')}: <span className="text-foreground">{photo.name}</span> ·{' '}
            {t(`sitePhoto.verdict.${photo.verdict}`)}
          </span>
        </p>
      ))}
      {proposal && (
        <span className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 text-xs"
            disabled={busy}
            onClick={() => onDecide('close', proposal.documentId)}
            data-testid="thread-site-photo-resolve"
            data-attr="thread-site-photo-resolve"
          >
            {t('sitePhoto.proposal.close')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            disabled={busy}
            onClick={() => onDecide('not_yet', proposal.documentId)}
            data-testid="thread-site-photo-not-yet"
            data-attr="thread-site-photo-not-yet"
          >
            {t('sitePhoto.proposal.notYet')}
          </Button>
        </span>
      )}
    </div>
  )
}
