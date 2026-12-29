'use client'

import { useState, type JSX, type MouseEvent } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { useBackCloses } from '@/hooks/use-back-closes'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AlignByPointsRequest } from '@/lib/drawing-reviews/changes-wire'
import { openPageSource } from '../../revision-compare/lib/page-source'
import { PageCanvas } from '../../revision-compare/page-canvas'
import type { CompareFile, SourceLoader } from '../../revision-compare/types'
import { usePageSize, usePageSource } from '../../revision-compare/use-page-sources'

const PANE_WIDTH = 340

type Point = [number, number]

const clampShare = (value: number) => Math.min(Math.max(value, 0), 1)

function PickPane({
  file,
  page,
  label,
  points,
  onPick,
  loadSource,
}: {
  file: CompareFile
  page: number
  label: string
  points: readonly Point[]
  onPick: (point: Point) => void
  loadSource: SourceLoader
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const state = usePageSource(file, loadSource)
  const source = state.status === 'ready' ? state.source : null
  const size = usePageSize(source, page)
  const scale = size ? PANE_WIDTH / size.width : 0
  const pick = (event: MouseEvent<HTMLButtonElement>) => {
    if (points.length >= 2) return
    const box = event.currentTarget.getBoundingClientRect()
    onPick([clampShare((event.clientX - box.left) / box.width), clampShare((event.clientY - box.top) / box.height)])
  }
  return (
    <figure className="flex min-w-0 flex-col gap-1.5" data-testid="align-pick-pane">
      <figcaption className="flex items-center justify-between text-xs">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">{t('review.revisionChanges.align.picked', { count: points.length })}</span>
      </figcaption>
      <div className="bg-desk ring-border relative overflow-hidden rounded-[6px] ring-1" style={{ width: PANE_WIDTH, maxWidth: '100%' }}>
        {state.status === 'failed' || state.status === 'not-comparable' ? (
          <p className="text-muted-foreground p-4 text-xs">{t('review.revisionChanges.align.loadFailed')}</p>
        ) : source && size ? (
          <div className="relative" style={{ width: size.width * scale, height: size.height * scale }}>
            <PageCanvas source={source} page={page} size={size} scale={scale} label={label} />
            <button
              type="button"
              onClick={pick}
              aria-label={`${label}: ${t('review.revisionChanges.align.point', { n: points.length + 1 })}`}
              data-attr="review-align-point-pick"
              className="absolute inset-0 cursor-crosshair focus-visible:ring-2 focus-visible:ring-ring/60"
            />
            {points.map(([x, y], index) => (
              <span
                key={index}
                aria-hidden
                className="bg-paper-ink text-paper-ink-foreground ring-paper-ink-foreground pointer-events-none absolute flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-medium ring-2"
                style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
              >
                {index + 1}
              </span>
            ))}
          </div>
        ) : (
          <div className="flex h-48 items-center justify-center">
            <Spinner />
          </div>
        )}
      </div>
    </figure>
  )
}

/** Pick the same two grid intersections on both revisions; the comparison runs again laid on them (v20). */
export function AlignByPointsDialog({
  open,
  onOpenChange,
  page,
  older,
  newer,
  onAlign,
  loadSource = openPageSource,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  page: number
  older: CompareFile & { number: number | null }
  newer: CompareFile & { number: number | null }
  onAlign: (input: AlignByPointsRequest) => Promise<unknown>
  loadSource?: SourceLoader
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [olderPoints, setOlderPoints] = useState<Point[]>([])
  const [newerPoints, setNewerPoints] = useState<Point[]>([])
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const ready = olderPoints.length === 2 && newerPoints.length === 2
  const name = (side: { number: number | null }) => (side.number ? t('review.revisionChanges.revision', { number: side.number }) : '')
  const again = () => {
    setOlderPoints([])
    setNewerPoints([])
    setState('idle')
  }
  const submit = async () => {
    if (olderPoints.length !== 2 || newerPoints.length !== 2) return
    setState('sending')
    try {
      await onAlign({ page, older: [olderPoints[0], olderPoints[1]], newer: [newerPoints[0], newerPoints[1]] })
      again()
      onOpenChange(false)
    } catch {
      setState('failed')
    }
  }
  useBackCloses(open, () => onOpenChange(false))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl" data-testid="align-by-points-dialog">
        <DialogHeader>
          <DialogTitle>{t('review.revisionChanges.align.title')}</DialogTitle>
          <DialogDescription>{t('review.revisionChanges.align.step')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 md:flex-row">
          <PickPane
            file={older}
            page={page}
            label={name(older)}
            points={olderPoints}
            onPick={(point) => setOlderPoints((was) => [...was, point].slice(0, 2))}
            loadSource={loadSource}
          />
          <PickPane
            file={newer}
            page={page}
            label={name(newer)}
            points={newerPoints}
            onPick={(point) => setNewerPoints((was) => [...was, point].slice(0, 2))}
            loadSource={loadSource}
          />
        </div>
        <Arrival>
          {state === 'failed' && (
            <p role="alert" className="text-destructive text-xs">
              {t('review.revisionChanges.align.failed')}
            </p>
          )}
        </Arrival>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={again} disabled={olderPoints.length + newerPoints.length === 0} data-attr="review-align-points-reset">
            {t('review.revisionChanges.align.again')}
          </Button>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} data-attr="review-align-cancel">
            {t('review.revisionChanges.align.cancel')}
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={!ready || state === 'sending'} data-attr="review-align-submit" data-testid="align-by-points-submit">
            {t('review.revisionChanges.align.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
