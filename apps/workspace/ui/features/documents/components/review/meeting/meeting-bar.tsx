'use client'

import type { JSX } from 'react'
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { reviewMeetingsCopy } from '@/i18n/namespaces/review-meetings'
import type { Walk, WalkTarget } from '@/lib/review-meetings/walk'

const Divider = () => <span aria-hidden className="bg-border mx-1 h-5 w-px shrink-0" />

export function MeetingBar({
  walk,
  onStep,
  onCreateMinutes,
}: {
  walk: Walk
  onStep: (target: WalkTarget) => void
  onCreateMinutes?: () => void
}): JSX.Element {
  const t = useTranslations(reviewMeetingsCopy)
  const next = walk.nextSheet
  return (
    <div
      role="toolbar"
      aria-label={t('bar.label')}
      className="bg-card flex max-w-full items-center gap-1 overflow-x-auto rounded-full border px-1.5 py-1 shadow-md"
      data-testid="meeting-bar"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 rounded-full pointer-coarse:size-11"
        disabled={!walk.previous}
        onClick={() => walk.previous && onStep(walk.previous)}
        aria-label={t('bar.previous')}
        title={`${t('bar.previous')} (K)`}
        data-attr="meeting-step-previous"
      >
        <ChevronLeft className="size-4" aria-hidden />
      </Button>
      <span className="text-foreground shrink-0 px-1 text-sm font-medium tabular-nums" data-testid="meeting-position">
        {walk.position === null ? t('bar.positionNone', { total: walk.total }) : t('bar.position', { position: walk.position, total: walk.total })}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 rounded-full pointer-coarse:size-11"
        disabled={!walk.next}
        onClick={() => walk.next && onStep(walk.next)}
        aria-label={t('bar.next')}
        title={`${t('bar.next')} (J)`}
        data-attr="meeting-step-next"
        data-testid="meeting-step-next"
      >
        <ChevronRight className="size-4" aria-hidden />
      </Button>
      {walk.hiding && (
        <>
          <Divider />
          <span
            className="text-muted-foreground inline-flex shrink-0 items-center gap-1.5 px-2 text-sm"
            title={t('bar.skippedHint')}
            data-testid="meeting-skipped"
          >
            <Lock className="size-3" aria-hidden />
            {t('bar.skipped', { skipped: walk.skippedSoFar, onSheet: walk.onThisSheet })}
          </span>
        </>
      )}
      {next && (
        <>
          <Divider />
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground h-8 shrink-0 rounded-full px-2 text-sm font-normal pointer-coarse:h-11"
            onClick={() => onStep({ documentId: next.documentId, annotationId: next.annotationId })}
            data-attr="meeting-next-sheet"
            data-testid="meeting-next-sheet"
          >
            {t('bar.nextSheet', { sheet: next.name, title: next.title })}
          </Button>
        </>
      )}
      {onCreateMinutes && (
        <>
          <Divider />
          <Button
            type="button"
            variant="ghost"
            className="h-8 shrink-0 rounded-full px-3 text-sm pointer-coarse:h-11"
            onClick={onCreateMinutes}
            data-attr="meeting-create-minutes"
          >
            {t('bar.createMinutes')}
          </Button>
        </>
      )}
    </div>
  )
}
