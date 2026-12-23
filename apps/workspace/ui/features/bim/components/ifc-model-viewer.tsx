'use client'

import { useState, type JSX } from 'react'
import dynamic from 'next/dynamic'
import { Boxes, ListTree, MonitorX, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { cn } from '@/lib/utils'
import { useModelViewport, type ModelViewport, type UseModelViewportOptions } from '../hooks/use-model-viewport'
import { formatDownloadProgress } from '../lib/format-value'
import { ViewerLegend, ViewerNotice, ViewerProgress } from './viewer'

export const IfcViewerCanvasLazy = dynamic(
  () => import('./ifc-viewer-canvas').then((module) => module.IfcViewerCanvas),
  { ssr: false }
)

export interface IfcModelViewerProps extends UseModelViewportOptions {
  className?: string
  onRetry?: () => void
  frame?: 'inline' | 'stage'
}

const FRAME = {
  inline: 'bg-desk rounded-control',
  stage: 'bg-sheet rounded-surface shadow-md',
} as const

export function IfcModelViewer({
  className,
  onRetry,
  frame = 'inline',
  ...options
}: IfcModelViewerProps): JSX.Element {
  const t = useTranslations(bimCopy)
  const shell = cn('relative overflow-hidden', FRAME[frame], className)
  const viewport = useModelViewport({
    ...options,
    compact: options.compact ?? true,
    onReload: onRetry,
  })

  const notice = viewportNotice(viewport, t)
  if (notice) return <div className={shell}>{notice}</div>

  if (!viewport.canvasProps) {
    return (
      <div className={shell}>
        <ModelViewportProgress phase="downloading" percent={null} />
      </div>
    )
  }

  return (
    <div className={shell}>
      <IfcViewerCanvasLazy {...viewport.canvasProps} className="size-full" />
      <ModelViewportProgress
        phase={viewport.status.phase}
        percent={viewport.status.percent}
        bytes={viewport.status.bytes}
        onCancel={viewport.download.cancel}
      />
      <ViewerLegend
        className="absolute bottom-2 left-2"
        entries={viewport.highlights.map((highlight) => ({
          status: highlight.status,
          label: highlight.label,
          count: highlight.expressIds.length,
        }))}
      />
    </div>
  )
}

export function viewportNotice(
  viewport: Pick<ModelViewport, 'webGpu' | 'status' | 'download'>,
  t: ReturnType<typeof useTranslations>,
  onSeeElements?: () => void
): JSX.Element | null {
  const withoutPicture = onSeeElements && <SeeElements onSee={onSeeElements} />
  if (!viewport.webGpu) {
    return (
      <ViewerNotice
        icon={MonitorX}
        title={t('viewer.unsupported.title')}
        description={t('viewer.unsupported.description')}
        action={withoutPicture}
      />
    )
  }
  if (viewport.status.phase === 'error' && viewport.status.cause === 'gpu') {
    return (
      <ViewerNotice
        icon={MonitorX}
        title={t('viewer.noGraphics.title')}
        description={t('viewer.noGraphics.description')}
        action={withoutPicture}
      />
    )
  }
  if (viewport.status.phase === 'error') {
    return (
      <ViewerNotice
        icon={MonitorX}
        title={t('viewer.unavailable.title')}
        description={t('viewer.unavailable.description')}
        detail={viewport.status.cause ? t(`viewer.unavailable.cause.${viewport.status.cause}`) : undefined}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <ViewerRetry onClick={viewport.download.restart} />
            {withoutPicture}
          </div>
        }
      />
    )
  }
  if (viewport.download.cancelled) {
    return (
      <ViewerNotice
        icon={Boxes}
        title={t('stage.download.cancelled.title')}
        description={t('stage.download.cancelled.description')}
        action={<ViewerRetry onClick={viewport.download.restart} label={t('stage.download.restart')} />}
      />
    )
  }
  return null
}

export function SeeElements({ onSee }: { onSee: () => void }): JSX.Element {
  const t = useTranslations(bimCopy)
  return (
    <Button variant="secondary" size="sm" onClick={onSee} data-attr="model-without-picture">
      <ListTree className="size-3.5" aria-hidden="true" />
      {t('viewer.noGraphics.action')}
    </Button>
  )
}

/** A try that fails at once would look like a dead button. */
const TRIES_VISIBLY_MS = 700

export function ViewerRetry({ onClick, label }: { onClick: () => void; label?: string }): JSX.Element {
  const t = useTranslations(bimCopy)
  const [trying, setTrying] = useState(false)
  const retry = (): void => {
    setTrying(true)
    setTimeout(() => {
      setTrying(false)
      onClick()
    }, TRIES_VISIBLY_MS)
  }
  return (
    <Button variant="secondary" size="sm" onClick={retry} disabled={trying} aria-busy={trying} data-attr="model-try-again">
      <RotateCcw className={cn('size-3.5', trying && 'animate-spin [animation-direction:reverse] motion-reduce:animate-none')} aria-hidden="true" />
      {label ?? t('loadFailed.action')}
    </Button>
  )
}

export function ModelViewportProgress({
  phase,
  percent,
  bytes,
  onCancel,
}: {
  phase: 'idle' | 'downloading' | 'parsing' | 'ready' | 'error'
  percent: number | null
  bytes?: { loaded: number; total: number }
  onCancel?: () => void
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  const { locale } = useLocale()
  if (phase === 'ready' || phase === 'error') return null
  const downloading = phase === 'downloading'
  const stopLabel = t('stage.download.cancel')
  return (
    <ViewerProgress
      label={t(phase === 'parsing' ? 'stage.building' : 'stage.loading')}
      percent={downloading ? percent : null}
      detail={
        downloading && bytes && bytes.loaded > 0
          ? formatDownloadProgress(bytes.loaded, bytes.total, locale, (loaded, total) =>
              t('stage.download.of', { loaded, total })
            )
          : undefined
      }
      cancel={onCancel && phase !== 'idle' ? { label: stopLabel, onClick: onCancel } : undefined}
    />
  )
}
