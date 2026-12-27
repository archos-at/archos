'use client'

import { Check, TriangleAlert } from 'lucide-react'
import { useState, type JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AnnotationView } from '@/lib/annotations/types'
import type { RevisionFactsView } from '@/lib/drawing-reviews/changes-wire'
import { formatShortDay, localCalendarDay } from '@/lib/format'

/** "Change · Revision 4": the kind line of a change's card. */
export function ChangeKindLine({ annotation }: { annotation: Pick<AnnotationView, 'change'> }): JSX.Element {
  const t = useTranslations(filesCopy)
  const revision = annotation.change?.revision
  return (
    <span className="text-muted-foreground text-xs" data-testid="change-kind-line">
      {revision ? t('review.revisionChanges.card.kind', { number: revision }) : t('review.revisionChanges.card.kindPlain')}
    </span>
  )
}

/** The body of a change's card (v15): the value before and after, where it came from, and Noted or Annotate. */
export function ChangeCardBody({
  annotation,
  revision,
  personId,
  onNoted,
  onAnnotate,
}: {
  annotation: Pick<AnnotationView, 'id' | 'change' | 'notedBy'>
  revision: RevisionFactsView | null
  personId: string | null
  onNoted: (annotationIds: string[]) => Promise<unknown>
  onAnnotate: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const change = annotation.change
  const noted = (annotation.notedBy ?? []).some((note) => note.personId === personId)
  const number = change?.revision ?? revision?.number ?? null
  const day = revision?.uploadedAt ? formatShortDay(localCalendarDay(new Date(revision.uploadedAt)), locale, localCalendarDay()) : null
  const provenance =
    number && day
      ? revision?.uploadedByName
        ? t('review.revisionChanges.card.provenance', { number, name: revision.uploadedByName, day })
        : t('review.revisionChanges.card.provenanceNoName', { number, day })
      : null
  const older = revision?.olderNumber ?? null
  const note = async () => {
    setState('sending')
    try {
      await onNoted([annotation.id])
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="flex flex-col gap-3" data-testid="change-card-body">
      {(change?.before || change?.after) && (
        <p className="text-sm tabular-nums" data-testid="change-card-values">
          {change.area && <span>{`${change.area}: `}</span>}
          {change.before && <s className="text-muted-foreground">{change.before}</s>}
          {change.before && change.after && ' '}
          {change.after && <span>{change.after}</span>}
        </p>
      )}
      <div className="text-muted-foreground flex flex-col gap-0.5 text-xs">
        {provenance && <span>{provenance}</span>}
        <span>{older && change?.beforeBox ? t('review.revisionChanges.card.unasked', { older }) : t('review.revisionChanges.card.unaskedPlain')}</span>
        {change?.guard && (
          <span className="text-warning inline-flex items-center gap-1 font-medium" data-testid="change-card-guard">
            <TriangleAlert className="size-3 shrink-0" aria-hidden />
            {t('review.revisionChanges.card.guardLook', { guard: t(`review.revisionChanges.card.guard.${change.guard}`) })}
          </span>
        )}
      </div>
      <Arrival>
        {state === 'failed' && (
          <p role="alert" className="text-destructive text-xs">
            {t('review.revisionChanges.card.noteFailed')}
          </p>
        )}
      </Arrival>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={noted || state === 'sending'}
          onClick={() => void note()}
          data-attr="review-change-noted"
          data-testid="change-card-noted"
          aria-pressed={noted}
        >
          <Check className="size-4" aria-hidden />
          {t('review.ballActions.noted')}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onAnnotate} data-attr="review-change-annotate" data-testid="change-card-annotate">
          {t('review.ballActions.annotate')}
        </Button>
      </div>
    </div>
  )
}
