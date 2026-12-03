'use client'

import { useEffect, useState, type JSX } from 'react'
import Image from 'next/image'
import { Camera, CircleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import { sitePhotoProposalOf, type MarkSitePhotoView } from '@/lib/annotations/site-photo-verdicts'
import type { SitePhotoDecision } from '@/lib/annotations/site-photo-wire'
import type { AnnotationView } from '@/lib/annotations/types'
import { formatCalendarDate } from '@/lib/format'
import { isOptimizerEligible } from '@/lib/images/optimizable'
import { cn } from '@/lib/utils'
import type { DocumentReview } from '../../hooks/use-document-review'
import { loadThumbnail } from '../file-card'
import { MarkBody } from './mark-body'
import type { OpenMark } from './review-panel'
import { reviewToast } from './review-toaster'

export interface SitePhotoProposal {
  annotation: AnnotationView
  photo: MarkSitePhotoView
}

export function sitePhotoProposals(annotations: readonly AnnotationView[]): SitePhotoProposal[] {
  return annotations.flatMap((annotation) => {
    const photo = sitePhotoProposalOf(annotation)
    return photo ? [{ annotation, photo }] : []
  })
}

function PhotoThumbnail({ photoId, label }: { photoId: string; label: string }): JSX.Element {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    loadThumbnail(photoId).then(
      (found) => live && setUrl(found),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [photoId])
  return (
    <span className="bg-muted text-muted-foreground relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-control" data-testid="site-photo-proposal-thumbnail">
      {url ? (
        <Image src={url} alt={label} fill sizes="40px" unoptimized={!isOptimizerEligible(url)} className="object-cover" />
      ) : (
        <Camera className="size-4" aria-label={label} />
      )}
    </span>
  )
}

function ProposalRow({
  proposal,
  viewerId,
  onOpen,
  onDecide,
}: {
  proposal: SitePhotoProposal
  viewerId: string | null
  onOpen: OpenMark
  onDecide: (decision: SitePhotoDecision) => Promise<void>
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [busy, setBusy] = useState<SitePhotoDecision | null>(null)
  const [failed, setFailed] = useState(false)
  const { annotation, photo } = proposal
  const date = formatCalendarDate(photo.takenAt, locale)
  const decide = async (decision: SitePhotoDecision) => {
    setBusy(decision)
    setFailed(false)
    try {
      await onDecide(decision)
    } catch {
      setFailed(true)
      setBusy(null)
    }
  }
  return (
    <li className="flex gap-3 rounded-control px-2.5 py-2.5" data-testid="site-photo-proposal">
      <PhotoThumbnail photoId={photo.documentId} label={t('sitePhoto.proposal.photo', { date })} />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          data-attr="site-photo-proposal-open"
          onClick={(event) => onOpen(annotation, event.detail === 0)}
          className="text-foreground focus-visible:ring-ring/60 line-clamp-2 rounded-sm text-left text-sm leading-5 outline-none hover:underline focus-visible:ring-2"
        >
          <MarkBody text={annotation.body} mentions={annotation.mentions} viewerId={viewerId} clamped />
        </button>
        <p className="text-muted-foreground text-xs leading-4" data-testid="site-photo-proposal-line">
          {t('sitePhoto.proposal.looksFixed', { date })}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy !== null}
            onClick={() => void decide('close')}
            data-testid="site-photo-proposal-close"
            data-attr="site-photo-proposal-close"
          >
            {t('sitePhoto.proposal.close')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy !== null}
            onClick={() => void decide('not_yet')}
            data-testid="site-photo-proposal-not-yet"
            data-attr="site-photo-proposal-not-yet"
          >
            {t('sitePhoto.proposal.notYet')}
          </Button>
        </div>
        {failed && (
          <p className="text-destructive mt-1 text-xs" role="alert">
            {t('sitePhoto.proposal.failed')}
          </p>
        )}
      </div>
    </li>
  )
}

export function SitePhotoProposals({
  review,
  onOpen,
  className,
}: {
  review: Pick<DocumentReview, 'annotations' | 'me' | 'decideSitePhoto'>
  onOpen: OpenMark
  className?: string
}): JSX.Element | null {
  const sheet = useTranslations(sheetReviewCopy)
  const t = useTranslations(filesCopy)
  const proposals = sitePhotoProposals(review.annotations)
  if (proposals.length === 0) return null
  return (
    <section aria-labelledby="review-needs-you-title" className={cn('mx-0.5 mb-2', className)} data-testid="review-needs-you">
      <h3 id="review-needs-you-title" className="text-foreground flex items-center gap-1.5 px-2.5 pt-1 pb-0.5 text-xs font-medium">
        <CircleAlert className="text-warning size-3.5" aria-hidden />
        {sheet('list.title')}
        <span className="text-muted-foreground tabular-nums">{proposals.length}</span>
      </h3>
      <ul className="space-y-0.5">
        {proposals.map((proposal) => (
          <ProposalRow
            key={`${proposal.annotation.id}:${proposal.photo.documentId}`}
            proposal={proposal}
            viewerId={review.me}
            onOpen={onOpen}
            onDecide={async (decision) => {
              await review.decideSitePhoto(proposal.annotation.id, proposal.photo.documentId, decision)
              if (decision === 'close') toast(t('sitePhoto.proposal.closedToast', { number: proposal.annotation.number }), reviewToast())
            }}
          />
        ))}
      </ul>
    </section>
  )
}
