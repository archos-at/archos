'use client'

import { useCallback, useEffect, useState, type JSX } from 'react'
import { Camera } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InspectorGroup, InspectorSection } from '@/components/ui/inspector-group'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { checkSitePhoto, readSitePhotoCheck, updateAnnotation } from '@/lib/annotations/client'
import type { SitePhotoCheck, SitePhotoMark, SitePhotoVerdict } from '@/lib/annotations/site-photo-wire'
import { reviewFilesHref } from '../lib/open-review'

export const SITE_PHOTO_TONE: Record<SitePhotoVerdict, 'success' | 'warning' | 'info'> = {
  fixed: 'success',
  still: 'warning',
  unclear: 'info',
}

type CheckState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'error' }
  | { status: 'done'; result: SitePhotoCheck }

type MarkOutcome = 'busy' | 'resolved' | 'failed'

export interface SitePhotoCheckProps {
  photoId: string
  projectId: string
  canCheck: boolean
  className?: string
}

export function SitePhotoCheckSection({ photoId, projectId, canCheck, className }: SitePhotoCheckProps): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [state, setState] = useState<CheckState>({ status: 'idle' })
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, MarkOutcome>>(() => new Map())

  useEffect(() => {
    let live = true
    readSitePhotoCheck(photoId).then(
      (result) => live && result.outcome !== 'never' && setState({ status: 'done', result }),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [photoId])

  const check = useCallback(() => {
    setState({ status: 'checking' })
    setOutcomes(new Map())
    checkSitePhoto(photoId).then(
      (result) => setState({ status: 'done', result }),
      () => setState({ status: 'error' }),
    )
  }, [photoId])

  const resolve = useCallback(async (mark: SitePhotoMark) => {
    const settle = (outcome: MarkOutcome) => setOutcomes((known) => new Map(known).set(mark.annotationId, outcome))
    settle('busy')
    try {
      await updateAnnotation(mark.documentId, mark.annotationId, { status: 'resolved', expectedStatus: 'open' })
      settle('resolved')
    } catch {
      settle('failed')
    }
  }, [])

  if (!canCheck && state.status !== 'done') return null
  const checking = state.status === 'checking'
  return (
    <InspectorSection label={t('sitePhoto.heading')} icon={Camera} className={className} data-testid="site-photo-check">
      <InspectorGroup className="space-y-3 p-3">
        {state.status === 'idle' && <p className="text-muted-foreground text-xs leading-relaxed">{t('sitePhoto.intro')}</p>}
        {checking && (
          <div className="space-y-2" data-testid="site-photo-checking" role="status">
            <Skeleton className="h-4 w-2/3" />
            <p className="text-muted-foreground text-xs">{t('sitePhoto.checking')}</p>
          </div>
        )}
        {state.status === 'error' && (
          <p className="text-error text-xs" role="alert" data-testid="site-photo-error">
            {t('sitePhoto.failed')}
          </p>
        )}
        {state.status === 'done' && (
          <CheckResult result={state.result} projectId={projectId} outcomes={outcomes} onResolve={(mark) => void resolve(mark)} />
        )}
        {canCheck && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-full"
            disabled={checking}
            onClick={check}
            data-testid="site-photo-check-run"
            data-attr="site-photo-check-run"
          >
            {state.status === 'done' || state.status === 'error' ? t('sitePhoto.checkAgain') : t('sitePhoto.check')}
          </Button>
        )}
      </InspectorGroup>
    </InspectorSection>
  )
}

function CheckResult({
  result,
  projectId,
  outcomes,
  onResolve,
}: {
  result: SitePhotoCheck
  projectId: string
  outcomes: ReadonlyMap<string, MarkOutcome>
  onResolve: (mark: SitePhotoMark) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const notes = [
    result.outcome === 'unreadable' && t('sitePhoto.unreadable'),
    result.outcome === 'failed' && t('sitePhoto.failed'),
    result.outcome === 'partly' && t('sitePhoto.partly'),
    result.outcome === 'checked' && result.marks.length === 0 && (result.asked > 0 ? t('sitePhoto.none') : t('sitePhoto.noMarks')),
    result.more && t('sitePhoto.more', { count: result.asked }),
    result.leftOut > 0 && t('sitePhoto.leftOut'),
  ].filter((note): note is string => typeof note === 'string')
  return (
    <div className="space-y-2" data-testid="site-photo-result" data-outcome={result.outcome}>
      {notes.map((note) => (
        <p key={note} className="text-muted-foreground text-xs leading-relaxed">
          {note}
        </p>
      ))}
      {result.marks.length > 0 && (
        <>
          <ol className="space-y-2">
            {result.marks.map((mark) => (
              <SitePhotoMarkRow
                key={mark.annotationId}
                mark={mark}
                projectId={projectId}
                outcome={outcomes.get(mark.annotationId)}
                onResolve={() => onResolve(mark)}
              />
            ))}
          </ol>
          <p className="text-muted-foreground text-[11px] leading-4">{t('sitePhoto.hint')}</p>
        </>
      )}
    </div>
  )
}

function SitePhotoMarkRow({
  mark,
  projectId,
  outcome,
  onResolve,
}: {
  mark: SitePhotoMark
  projectId: string
  outcome: MarkOutcome | undefined
  onResolve: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <li
      className="bg-sheet space-y-1.5 rounded-control p-2 text-sm"
      data-testid="site-photo-mark"
      data-verdict={mark.verdict}
    >
      <div className="flex items-start gap-2">
        <span className="line-clamp-2 min-w-0 flex-1">{mark.body}</span>
        <Badge variant={SITE_PHOTO_TONE[mark.verdict]} data-testid="site-photo-verdict">
          {t(`sitePhoto.verdict.${mark.verdict}`)}
        </Badge>
      </div>
      <p className="text-muted-foreground truncate text-xs">
        {t('sitePhoto.where', { name: mark.documentName, number: mark.number })}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="ghost" size="sm" asChild data-testid="site-photo-show" data-attr="site-photo-show">
          <a href={reviewFilesHref(projectId, { documentId: mark.documentId, annotationId: mark.annotationId })}>
            {t('sitePhoto.showMark')}
          </a>
        </Button>
        <MarkAction mark={mark} outcome={outcome} onResolve={onResolve} />
      </div>
    </li>
  )
}

function MarkAction({
  mark,
  outcome,
  onResolve,
}: {
  mark: SitePhotoMark
  outcome: MarkOutcome | undefined
  onResolve: () => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (outcome === 'resolved') {
    return (
      <span className="text-muted-foreground text-xs" role="status" data-testid="site-photo-resolved">
        {t('sitePhoto.resolved')}
      </span>
    )
  }
  if (!mark.open) {
    return <span className="text-muted-foreground text-xs">{t('sitePhoto.closed')}</span>
  }
  if (mark.proposal !== 'resolve') return null
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={outcome === 'busy'}
        onClick={onResolve}
        data-testid="site-photo-resolve"
        data-attr="site-photo-resolve"
      >
        {t('sitePhoto.resolve')}
      </Button>
      {outcome === 'failed' && (
        <span className="text-error text-xs" role="alert" data-testid="site-photo-action-failed">
          {t('sitePhoto.actionFailed')}
        </span>
      )}
    </>
  )
}
