'use client'

import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { MessageSquarePlus, MessagesSquare } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { FramedRegion } from '@/features/chat/ask-frame'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import type { AnnotationView } from '@/lib/annotations/types'
import type { ChangeView, ComparisonView } from '@/lib/drawing-reviews/changes-wire'
import type { FileItem } from '../../file-types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { askAboutFile } from '../../lib/ask-about-file'
import { cropOf } from '../../lib/revision-change-list'
import { openPageSource } from '../revision-compare/lib/page-source'
import type { CompareFile, PageSource, SourceLoader } from '../revision-compare/types'
import { usePageSize, usePageSource } from '../revision-compare/use-page-sources'

const CROP_FRAME = { width: 136, height: 160 }

type Box = ChangeView['newerBox']

/** Whether this reader may ask the agent here, and, beside a chat, where the change's place goes instead of a new conversation. */
export interface ChangeAsk {
  can: boolean
  beside: ((region: FramedRegion) => void) | null
}

/** What one change made: Vorher and Nachher side by side, the Anmerkung it answers, and the next step. */
export function ChangeCard({
  change,
  comparison,
  file,
  names,
  asked,
  review,
  projectId,
  ask,
  onAnnotate,
  onResolved,
  loadSource = openPageSource,
}: {
  change: ChangeView
  comparison: Pick<ComparisonView, 'olderDocumentId' | 'olderVersionId' | 'olderPage'>
  file: FileItem
  names: { newer: string | null; older: string | null }
  asked: AnnotationView | null
  review: Pick<DocumentReview, 'update' | 'canAnnotate' | 'draft'>
  projectId: string | null
  ask: ChangeAsk
  onAnnotate: (change: ChangeView) => void
  onResolved: (number: number) => void
  loadSource?: SourceLoader
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const router = useRouter()
  const [resolving, setResolving] = useState<'idle' | 'busy' | 'failed'>('idle')
  const waitsId = useId()
  const draftOpen = review.draft !== null
  const before = change.olderBox ?? (change.kind === 'added' ? null : change.newerBox)
  const olderFile: CompareFile = { id: comparison.olderDocumentId, filename: file.filename, versionId: comparison.olderVersionId }
  const newerFile: CompareFile = { id: file.id, filename: file.filename }
  const resolve = async (annotation: AnnotationView) => {
    setResolving('busy')
    try {
      await review.update(annotation.id, { status: 'resolved', expectedStatus: 'open' })
      setResolving('idle')
      onResolved(annotation.number)
    } catch {
      setResolving('failed')
    }
  }
  return (
    <div data-testid="change-card" className="flex flex-col gap-3 pt-1 pb-2">
      <div className="grid grid-cols-2 gap-2">
        <figure className="flex min-w-0 flex-col gap-1">
          <figcaption className="text-muted-foreground truncate text-xs">
            {names.older ? t('card.before', { name: names.older }) : t('card.beforePlain')}
          </figcaption>
          {before ? (
            <Crop
              file={olderFile}
              page={change.olderPage ?? comparison.olderPage ?? change.page}
              box={before}
              label={names.older ? t('card.before', { name: names.older }) : t('card.beforePlain')}
              loadSource={loadSource}
            />
          ) : (
            <CropNote words={t('card.added')} />
          )}
        </figure>
        <figure className="flex min-w-0 flex-col gap-1">
          <figcaption className="text-muted-foreground truncate text-xs">
            {names.newer ? t('card.after', { name: names.newer }) : t('card.afterPlain')}
          </figcaption>
          <Crop
            file={newerFile}
            page={change.page}
            box={change.newerBox}
            label={names.newer ? t('card.after', { name: names.newer }) : t('card.afterPlain')}
            loadSource={loadSource}
          />
        </figure>
      </div>
      {asked && (
        <div className="flex flex-col gap-1.5" data-testid="change-asked-by">
          <p className="text-foreground text-sm">
            {t('card.askedHere', { number: asked.number, text: asked.title ?? asked.body })}
          </p>
          {asked.canEdit && (
            <div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={resolving === 'busy'}
                onClick={() => void resolve(asked)}
                data-attr="document-change-resolve"
              >
                {t('card.resolve', { number: asked.number })}
              </Button>
            </div>
          )}
          <Arrival>
            {resolving === 'failed' && (
              <p role="alert" className="text-feedback-danger text-xs">
                {t('card.resolveFailed')}
              </p>
            )}
          </Arrival>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {ask.can && (ask.beside || projectId) && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5"
            data-attr="document-change-ask"
            data-testid="change-ask"
            onClick={() => {
              if (ask.beside) ask.beside({ page: change.page, ...change.newerBox })
              else if (projectId)
                askAboutFile({
                  projectId,
                  file,
                  ask: t('card.askText', { words: change.words, page: change.page }),
                  navigate: (href) => router.push(href),
                })
            }}
          >
            <MessagesSquare className="size-3.5" aria-hidden />
            {t('card.ask')}
          </Button>
        )}
        {review.canAnnotate && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5"
            disabled={draftOpen}
            aria-describedby={draftOpen ? waitsId : undefined}
            data-attr="document-change-annotate"
            data-testid="change-annotate"
            onClick={() => onAnnotate(change)}
          >
            <MessageSquarePlus className="size-3.5" aria-hidden />
            {t('card.annotate')}
          </Button>
        )}
        {review.canAnnotate && draftOpen && (
          <p id={waitsId} className="text-muted-foreground w-full text-xs" data-testid="change-annotate-waits">
            {t('card.annotateWaits')}
          </p>
        )}
      </div>
    </div>
  )
}

function CropNote({ words }: { words: string }): JSX.Element {
  return (
    <div
      className="bg-sheet text-muted-foreground rounded-surface flex h-24 items-center justify-center px-2 text-center text-xs shadow-sm"
      data-testid="change-crop-note"
    >
      {words}
    </div>
  )
}

function Crop({
  file,
  page,
  box,
  label,
  loadSource,
}: {
  file: CompareFile
  page: number
  box: Box
  label: string
  loadSource: SourceLoader
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const state = usePageSource(file, loadSource)
  const source = state.status === 'ready' ? state.source : null
  const size = usePageSize(source, page)
  if (state.status === 'failed' || state.status === 'not-comparable') return <CropNote words={t('card.cropFailed')} />
  if (!source || !size) return <Skeleton aria-hidden className="rounded-surface h-24" />
  return <CropCanvas source={source} page={page} size={size} box={box} label={label} />
}

function CropCanvas({
  source,
  page,
  size,
  box,
  label,
}: {
  source: PageSource
  page: number
  size: { width: number; height: number }
  box: Box
  label: string
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [failed, setFailed] = useState(false)
  const { window: shown, scale, width, height } = cropOf(box, size, CROP_FRAME)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const pixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
    const region = { x: shown.x * size.width * scale, y: shown.y * size.height * scale, width, height }
    const render = source.render(page, canvas, { scale, pixelRatio, region })
    render.promise.catch(() => setFailed(true))
    return () => render.cancel()
  }, [source, page, scale, width, height, shown.x, shown.y, size.width, size.height])
  if (failed) return <CropNote words={t('card.cropFailed')} />
  const at = (start: number, from: number, of: number) => `${((start - from) / of) * 100}%`
  return (
    <div className="bg-sheet rounded-surface flex justify-center overflow-hidden shadow-sm">
      <div className="relative max-w-full" style={{ width, aspectRatio: `${width} / ${height}` }}>
        <canvas ref={canvasRef} role="img" aria-label={label} data-testid="change-crop" className="block size-full" />
        <span
          aria-hidden
          className="change-mark absolute"
          style={{
            left: at(box.x, shown.x, shown.w),
            top: at(box.y, shown.y, shown.h),
            width: `${(box.w / shown.w) * 100}%`,
            height: `${(box.h / shown.h) * 100}%`,
          }}
        />
      </div>
    </div>
  )
}
