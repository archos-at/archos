'use client'

import { useState, type JSX } from 'react'
import { ArrowLeft, ImageOff, LocateFixed, MessageSquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CommentPin, COMMENT_PIN_ON_POINT } from '@/components/ui/comment-pin'
import { Spinner } from '@/components/ui/spinner'
import {
  DraftCard,
  MarkRowContent,
  ThreadCard,
  markInk,
  markRowClassName,
} from '@/features/documents'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { isLive, type AnnotationView } from '@/lib/annotations/types'
import { cn } from '@/lib/utils'
import { Arrival } from '@/components/motion/height-arrival'
import type { MarksNotice, ModelMarks } from '../hooks/use-model-marks'
import { snapshotHref } from '../lib/viewpoint-client'
import { ModelMarksBcf } from './model-marks-bcf'
import { ShowMark } from './show-in-program'
import { ViewerSheet } from './viewer'

type Translate = ReturnType<typeof useTranslations>

function noticeText(t: Translate, notice: MarksNotice | null): string | null {
  if (!notice) return null
  switch (notice.kind) {
    case 'missing':
      return notice.count === 1
        ? t('marks.notice.missingOne')
        : t('marks.notice.missing', { count: notice.count })
    case 'planes':
      return t('marks.notice.planes', { count: notice.count })
    case 'captureFailed':
      return t('marks.notice.captureFailed')
    case 'jumpFailed':
      return t('marks.notice.jumpFailed')
    case 'snapshotFailed':
      return t('marks.notice.snapshotFailed')
    case 'cut':
      return [
        notice.notices.selectionCut ? t('marks.notice.selectionCut') : null,
        notice.notices.visibilityDropped ? t('marks.notice.visibilityDropped') : null,
        notice.notices.boxDropped ? t('marks.notice.boxDropped') : null,
        notice.notices.noSnapshot ? t('marks.notice.noSnapshot') : null,
      ]
        .filter(Boolean)
        .join(' ')
  }
}

function pictureSrc(marks: ModelMarks, annotation: AnnotationView): string | null {
  const local = marks.pictureOf(annotation)
  if (local) return local
  if (!annotation.viewpoint?.hasSnapshot || !marks.documentId) return null
  return snapshotHref(marks.documentId, annotation.id, annotation.viewpoint.id)
}

/** The picture the view was set on, with the pin where the mark sits on it. */
function ViewPicture({
  src,
  x,
  y,
  number,
  ink,
  label,
  placed = true,
  done = false,
}: {
  src: string | null
  x: number | null
  y: number | null
  number: number | null
  ink: string
  label: string
  placed?: boolean
  done?: boolean
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div
        className="bg-muted text-muted-foreground rounded-control flex h-20 items-center justify-center gap-2 text-xs"
        data-testid="mark-snapshot-missing"
      >
        <ImageOff className="size-4" aria-hidden />
        {t('marks.noPicture')}
      </div>
    )
  }
  return (
    <div className="relative mx-auto w-fit max-w-full" data-testid="mark-snapshot">
      {/* oxlint-disable-next-line next/no-img-element -- a private binary served with the reader's session; the image optimiser would fetch it without one */}
      <img
        src={src}
        alt={label}
        onError={() => setFailed(true)}
        className="border-border rounded-control block max-h-32 w-auto max-w-full border sm:max-h-52"
      />
      {x !== null && y !== null && (
        <span
          className="pointer-events-none absolute"
          style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
        >
          <CommentPin
            as="span"
            number={number ?? undefined}
            color={ink}
            active={placed && !done}
            done={done}
            pending={!placed}
            className={COMMENT_PIN_ON_POINT}
            aria-hidden
          />
        </span>
      )}
    </div>
  )
}

function JumpButton({
  marks,
  annotation,
}: {
  marks: ModelMarks
  annotation: AnnotationView
}): JSX.Element {
  const t = useTranslations(bimCopy)
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="gap-1.5"
      data-testid="mark-jump"
      data-attr="model-mark-jump"
      disabled={!marks.canJump}
      title={marks.canJump ? undefined : t('marks.waitForModel')}
      onClick={() => void marks.jump(annotation.id)}
    >
      <LocateFixed className="size-3.5" aria-hidden />
      {t('marks.jump')}
    </Button>
  )
}

function Thumbnail({ src }: { src: string | null }): JSX.Element {
  if (!src)
    return <span className="bg-muted rounded-control block h-10 w-14 shrink-0" aria-hidden />
  return (
    // oxlint-disable-next-line next/no-img-element -- a private binary served with the reader's session
    <img
      src={src}
      alt=""
      loading="lazy"
      className="border-border rounded-control block h-10 w-14 shrink-0 border object-cover"
    />
  )
}

function MarkList({ marks }: { marks: ModelMarks }): JSX.Element {
  const t = useTranslations(bimCopy)
  const { review } = marks
  if (review.load === 'error') {
    return (
      <div className="flex flex-col items-start gap-2 py-3" role="alert">
        <p className="text-sm">{t('marks.notice.loadFailed')}</p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={review.retry}
          data-attr="model-marks-retry"
        >
          {t('marks.retry')}
        </Button>
      </div>
    )
  }
  if (review.load === 'loading') {
    return (
      <p className="text-muted-foreground flex items-center gap-2 py-3 text-sm" role="status">
        <Spinner size="sm" />
        {t('marks.loading')}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <div className="flex gap-1" role="group" aria-label={t('marks.filter.label')}>
          {(['open', 'closed'] as const).map((filter) => (
            <Button
              key={filter}
              type="button"
              size="sm"
              variant={marks.filter === filter ? 'secondary' : 'ghost'}
              aria-pressed={marks.filter === filter}
              className="gap-1.5"
              onClick={() => marks.setFilter(filter)}
              data-attr="model-marks-filter"
            >
              {t(`marks.filter.${filter}`)}
              <span className="text-muted-foreground tabular-nums">{marks.counts[filter]}</span>
            </Button>
          ))}
        </div>
        <span className="ml-auto">
          <ModelMarksBcf marks={marks} />
        </span>
      </div>
      {marks.listed.length === 0 ? (
        <div key={`empty-${marks.filter}`} className="arrives px-1 py-3" data-testid="marks-empty">
          {marks.filter === 'closed' ? (
            <p className="text-muted-foreground text-sm">{t('marks.empty.closed')}</p>
          ) : (
            <>
              <p className="text-sm font-medium">{t('marks.empty.title')}</p>
              <p className="text-muted-foreground mt-1 text-xs leading-5">
                {review.canAnnotate ? t('marks.empty.body') : t('marks.empty.readOnly')}
              </p>
            </>
          )}
        </div>
      ) : (
        <ul key={marks.filter} className="arrives -mx-1 flex flex-col" data-testid="marks-list">
          {marks.listed.map((annotation) => (
            <li key={annotation.id} className="flex">
              <button
                type="button"
                data-testid="mark-row"
                aria-current={annotation.id === review.selectedId || undefined}
                className={cn(markRowClassName(annotation.id === review.selectedId), 'items-start')}
                onClick={() => marks.openMark(annotation.id)}
              >
                <span className="min-w-0 flex-1">
                  <MarkRowContent
                    annotation={annotation}
                    viewerId={review.me}
                    unread={review.unread.has(annotation.id)}
                  />
                </span>
                <Thumbnail src={pictureSrc(marks, annotation)} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function OpenMark({
  marks,
  annotation,
}: {
  marks: ModelMarks
  annotation: AnnotationView
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const src = pictureSrc(marks, annotation)
  return (
    <div className="arrives flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mr-auto -ml-2 gap-1"
          onClick={() => marks.openMark(null)}
          data-attr="model-mark-back"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {t('marks.all')}
        </Button>
        <JumpButton marks={marks} annotation={annotation} />
        {marks.documentId && <ShowMark key={annotation.id} documentId={marks.documentId} mark={annotation} />}
      </div>
      <ViewPicture
        key={src ?? 'no-picture'}
        src={src}
        x={annotation.x}
        y={annotation.y}
        number={annotation.number}
        ink={markInk(annotation)}
        label={t('marks.snapshot', { number: annotation.number })}
        done={!isLive(annotation)}
      />
      <ThreadCard
        key={annotation.id}
        review={marks.review}
        annotation={annotation}
        placement="docked"
        canPickAssignee={marks.canPickAssignee}
        onCopyLink={marks.copyLink}
      />
    </div>
  )
}

function Composer({ marks }: { marks: ModelMarks }): JSX.Element | null {
  const t = useTranslations(bimCopy)
  const draft = marks.draft
  const placed = marks.review.draft
  if (!draft || !placed) return null
  return (
    <div className="arrives flex flex-col gap-3">
      <ViewPicture
        src={draft.pictureUrl}
        x={draft.x}
        y={draft.y}
        number={null}
        ink="var(--paper-ink)"
        label={t('marks.draftSnapshot')}
        placed={false}
      />
      <DraftCard review={marks.review} draft={placed} placement="docked" />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start"
        onClick={marks.dropDraft}
        data-attr="model-mark-discard"
      >
        {t('marks.cancel')}
      </Button>
    </div>
  )
}

function PanelBody({ marks }: { marks: ModelMarks }): JSX.Element {
  const t = useTranslations(bimCopy)
  const { review } = marks
  const selected =
    review.annotations.find((annotation) => annotation.id === review.selectedId) ?? null
  if (marks.capturing) {
    return (
      <p className="text-muted-foreground flex items-center gap-2 py-3 text-sm" role="status">
        <Spinner size="sm" />
        {t('marks.capturing')}
      </p>
    )
  }
  if (marks.draft && review.draft) return <Composer marks={marks} />
  if (selected) return <OpenMark marks={marks} annotation={selected} />
  return <MarkList marks={marks} />
}

const composing = (marks: ModelMarks): boolean =>
  marks.capturing || (marks.draft !== null && marks.review.draft !== null)

function PanelFoot({ marks, text }: { marks: ModelMarks; text: string | null }): JSX.Element {
  const t = useTranslations(bimCopy)
  const canStart = marks.review.canAnnotate && !composing(marks)
  return (
    <div className="flex flex-col gap-2">
      <Arrival>
        {text && (
          <div
            className="text-muted-foreground flex items-start gap-2 text-xs leading-5"
            role="status"
            data-testid="marks-notice"
          >
            <p className="min-w-0 flex-1">{text}</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-my-1 h-6 shrink-0 px-2 text-xs"
              onClick={marks.dismissNotice}
              data-attr="model-marks-notice-dismiss"
            >
              {t('marks.dismiss')}
            </Button>
          </div>
        )}
      </Arrival>
      {canStart && (
        <Button
          type="button"
          size="sm"
          className="w-full gap-1.5"
          disabled={!marks.canCapture}
          title={marks.canCapture ? undefined : t('marks.waitForModel')}
          onClick={() => marks.startMark()}
          data-testid="mark-start"
          data-attr="model-mark-start"
        >
          <MessageSquarePlus className="size-4" aria-hidden />
          {t('marks.annotate')}
        </Button>
      )}
    </div>
  )
}

export function ModelMarksPanel({
  marks,
  placement,
  swapped = false,
}: {
  marks: ModelMarks
  placement: 'side' | 'bottom'
  /** Takes the place of another panel: the surface stays, only what it holds changes. */
  swapped?: boolean
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  if (!marks.available || !marks.open) return null
  const live = marks.counts.open
  const text = noticeText(t, marks.notice)
  const foot = text !== null || (marks.review.canAnnotate && !composing(marks))
  return (
    <ViewerSheet
      placement={placement}
      title={t('marks.title')}
      subtitle={live > 0 ? t('marks.openCount', { count: live }) : undefined}
      closeLabel={t('marks.close')}
      onClose={marks.close}
      footer={foot ? <PanelFoot marks={marks} text={text} /> : undefined}
      className={placement === 'side' ? cn('w-[min(26.5rem,calc(100vw-2rem))]', swapped && 'max-h-none animate-none self-stretch') : undefined}
    >
      <div data-testid="model-marks-panel" className={cn(swapped && 'animate-in fade-in-40 duration-base ease-out motion-reduce:animate-none')}>
        <PanelBody marks={marks} />
      </div>
    </ViewerSheet>
  )
}
