'use client'

import { useEffect, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { FloatingNote } from '@/components/ui/floating-toolbar'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AnnotationBatchMark } from '@/lib/annotations/batch-wire'
import type { DetectedRoom, TapeCount } from '@/lib/drawing-tape/wire'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { CountFindings } from './count-findings'
import { DetectedRoomsPanel } from './detected-rooms-panel'
import { MeasureModeStrip } from './measure-mode-strip'

const step = (tape: DocumentReview['tape']): 'start' | 'next' | 'close' => {
  const placed = tape.phase === 'placing' ? tape.points.length : 0
  if (placed === 0) return 'start'
  return tape.mode === 'area' && placed >= 3 ? 'close' : 'next'
}

export function MeasureStack({
  review,
  page,
  touch,
  scale,
  onSetScale,
  onShow,
  settingScale = false,
}: {
  review: Pick<DocumentReview, 'tool' | 'setTool' | 'tape'> & Partial<Pick<DocumentReview, 'create' | 'createBatch' | 'rooms'>>
  page: number
  touch: boolean
  scale: JSX.Element
  onSetScale?: (page: number) => void
  onShow?: (page: number, room: DetectedRoom) => void
  settingScale?: boolean
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { tape, rooms } = review
  const shownPage = tape.page ?? page
  const { load } = tape
  const on = review.tool === 'measure' && tape.available
  useEffect(() => {
    if (on) load(shownPage)
  }, [on, load, shownPage])
  const wanted = on && Boolean(rooms?.wanted)
  const detect = rooms?.detect
  useEffect(() => {
    if (wanted) detect?.(page)
  }, [wanted, detect, page])
  if (!on) return null
  const where = tape.phase === 'placing' ? step(tape) : 'start'
  const guide = touch
    ? [
        t(`review.measure.hintTouch.${tape.mode}.${where}`),
        where === 'start' ? t('review.measure.hintTouch.zoom') : null,
      ]
    : [t(`review.measure.hint.${tape.mode}.${where}`), t('review.measure.hint.escape')]
  const unscaled = tape.unscaled(shownPage) && tape.mode !== 'count'
  const note = unscaled
    ? t('review.measure.noScale')
    : tape.phase === 'measuring'
      ? t('review.measure.measuring')
      : tape.phase === 'failed'
        ? t('review.measure.failed')
        : tape.phase === 'refused'
          ? t(`review.measure.refused.${tape.refusal?.code ?? 'other'}`)
          : tape.phase === 'measured'
            ? null
            : guide.filter(Boolean).join(' · ')
  return (
    <>
      <MeasureModeStrip
        unscaled={tape.unscaled(shownPage)}
        tape={tape}
        onExit={() => {
          rooms?.clear()
          review.setTool('select')
        }}
        onDetectRooms={rooms?.available ? () => rooms.detect(page) : undefined}
        detecting={rooms?.phase === 'detecting'}
        scale={scale}
      />
      {rooms && !settingScale && <DetectedRoomsPanel rooms={rooms} onShow={onShow} onSetScale={onSetScale} />}
      {note && !settingScale && (
        <FloatingNote
          role={
            tape.phase === 'failed' || tape.phase === 'refused' || unscaled
              ? 'alert'
              : 'status'
          }
          data-testid="review-tool-hint"
          data-phase={tape.phase}
          data-code={tape.refusal?.code}
          title={
            tape.refusal
              ? [tape.refusal.reason, tape.refusal.remedy].filter(Boolean).join(' ')
              : undefined
          }
        >
          {note}
          {unscaled && onSetScale && (
            <Button
              size="sm"
              variant="secondary"
              className="pointer-events-auto ml-2 h-7 pointer-coarse:h-11"
              data-testid="measure-set-scale"
              onClick={() => onSetScale(shownPage)}
            >
              {t('review.measure.scale.set')}
            </Button>
          )}
        </FloatingNote>
      )}
      {tape.count && tape.page !== null && !settingScale && (
        <CountResult
          count={tape.count}
          page={tape.page ?? page}
          onFindings={review.createBatch}
          onKeep={(body) => {
            const [x, y, w, h] = tape.count?.example ?? [0, 0, 0, 0]
            const place = { page: tape.page ?? page, shape: 'region' as const, x, y, w, h, points: null }
            return review.create ? review.create({ kind: 'hint', body }, place) : Promise.resolve(null)
          }}
          onDiscard={tape.clear}
        />
      )}
    </>
  )
}

function CountResult({
  count,
  page,
  onKeep,
  onFindings,
  onDiscard,
}: {
  count: TapeCount
  page: number
  onKeep: (body: string) => Promise<unknown>
  onFindings?: (marks: AnnotationBatchMark[]) => Promise<unknown>
  onDiscard: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [name, setName] = useState('')
  const [state, setState] = useState<'open' | 'busy' | 'kept' | 'failed'>('open')
  const said = t('review.measure.count.found', { total: count.total })
  const keep = async () => {
    setState('busy')
    try {
      const label = name.trim()
      await onKeep(label ? t('review.measure.count.keptNamed', { total: count.total, name: label }) : said)
      setState('kept')
    } catch {
      setState('failed')
    }
  }
  return (
    <FloatingNote
      role="status"
      data-testid="measure-count"
      data-total={count.total}
      className="pointer-events-auto flex-wrap max-sm:flex-col max-sm:items-stretch max-sm:gap-2 max-sm:p-3"
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-foreground font-medium tabular-nums max-sm:text-sm" data-testid="measure-count-besides">
          {said}
        </span>
        <span className="tabular-nums" data-testid="measure-count-with-example">
          {t('review.measure.count.withExample', { withExample: count.withExample })}
        </span>
      </span>
      {state === 'kept' ? (
        <span>{t('review.measure.count.kept')}</span>
      ) : (
        <Input
          value={name}
          maxLength={120}
          placeholder={t('review.measure.count.namePlaceholder')}
          aria-label={t('review.measure.count.namePlaceholder')}
          data-testid="measure-count-name"
          className="h-7 w-36 text-xs max-sm:h-11 max-sm:w-full max-sm:text-base"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void keep()
            }
          }}
        />
      )}
      <span className="flex flex-wrap items-center gap-1.5 max-sm:[&_button]:flex-1">
        {state !== 'kept' && (
          <>
            <Button
              size="sm"
              variant="secondary"
              className="h-7 pointer-coarse:h-11"
              data-testid="measure-count-discard"
              onClick={onDiscard}
            >
              {t('review.measure.discard')}
            </Button>
            <Button
              size="sm"
              className="h-7 pointer-coarse:h-11"
              disabled={state === 'busy'}
              data-testid="measure-count-keep"
              onClick={() => void keep()}
            >
              {t('review.measure.count.keep')}
            </Button>
          </>
        )}
        {onFindings && <CountFindings count={count} page={page} name={name} onCreate={onFindings} />}
      </span>
      {state === 'failed' && (
        <span role="alert" className="text-destructive">
          {t('review.measure.failed')}
        </span>
      )}
    </FloatingNote>
  )
}
