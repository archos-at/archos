'use client'

import { useEffect, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { FloatingNote } from '@/components/ui/floating-toolbar'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { DetectedRoom } from '@/lib/drawing-tape/wire'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { closesShape, type StripMode } from '../../../hooks/use-sheet-tape'
import { DetectedRoomsPanel } from './detected-rooms-panel'
import { MeasureModeStrip } from './measure-mode-strip'

const step = (tape: DocumentReview['tape']): 'start' | 'next' | 'close' => {
  const placed = tape.phase === 'placing' ? tape.points.length : 0
  if (placed === 0) return 'start'
  return closesShape(tape.mode, placed) ? 'close' : 'next'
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
  review: Pick<DocumentReview, 'tool' | 'setTool' | 'tape'> & Partial<Pick<DocumentReview, 'rooms'>>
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
  const { setMode } = tape
  const counting = tape.mode === 'count'
  useEffect(() => {
    if (on) load(shownPage)
  }, [on, load, shownPage])
  useEffect(() => {
    if (on && counting) setMode('drawn')
  }, [on, counting, setMode])
  const wanted = on && Boolean(rooms?.wanted)
  const detect = rooms?.detect
  useEffect(() => {
    if (wanted) detect?.(page)
  }, [wanted, detect, page])
  if (!on || counting) return null
  const mode = tape.mode as StripMode
  const where = tape.phase === 'placing' ? step(tape) : 'start'
  const guide = touch
    ? [
        t(`review.measure.hintTouch.${mode}.${where}`),
        where === 'start' ? t('review.measure.hintTouch.zoom') : null,
      ]
    : [t(`review.measure.hint.${mode}.${where}`), t('review.measure.hint.escape')]
  const unscaled = tape.unscaled(shownPage) && mode === 'room'
  const sheetOnly = tape.unscaled(shownPage) && mode === 'drawn'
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
            : [sheetOnly ? t('review.measure.sheetOnly') : null, ...guide].filter(Boolean).join(' · ')
  return (
    <>
      <MeasureModeStrip
        unscaled={tape.unscaled(shownPage)}
        tape={tape}
        onExit={() => {
          rooms?.hide()
          review.setTool('select')
        }}
        onDetectRooms={rooms?.available ? rooms.request : undefined}
        detecting={Boolean(rooms?.listed) && rooms?.phase === 'detecting'}
        scale={scale}
        touch={touch}
      />
      {rooms?.listed && !settingScale && <DetectedRoomsPanel rooms={rooms} onShow={onShow} onSetScale={onSetScale} onClose={rooms.hide} />}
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
          {(unscaled || sheetOnly) && onSetScale && (
            <Button
              size="sm"
              variant="secondary"
              className="pointer-events-auto ml-2 h-7 text-xs pointer-coarse:h-11"
              data-testid="measure-set-scale"
              onClick={() => onSetScale(shownPage)}
            >
              {t('review.measure.scale.set')}
            </Button>
          )}
        </FloatingNote>
      )}
    </>
  )
}
