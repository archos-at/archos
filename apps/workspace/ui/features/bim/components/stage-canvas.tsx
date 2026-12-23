import type { JSX } from 'react'

import { Boxes, MonitorX } from 'lucide-react'
import { Button } from '@/components/ui/button'

import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { cn } from '@/lib/utils'

import { useModelViewport } from '../hooks/use-model-viewport'
import type { ViewerBridge } from '../lib/viewpoint-bridge'
import type { IfcViewerCanvasProps } from './ifc-viewer-canvas-contract'

import {
  IfcViewerCanvasLazy,
  ModelViewportProgress,
  SeeElements,
  ViewerRetry,
  viewportNotice,
} from './ifc-model-viewer'

import { ViewerNotice } from './viewer'

export function StageCanvas({
  isLoading,
  error,
  onRetry,
  onClose,
  onSeeElements,
  hasModels,
  model,
  source,
  viewport,
  bridge,
  canvasOverride = null,
  isVeiled = false,
}: {
  isLoading: boolean
  error: string | null
  onRetry: () => void
  onClose?: () => void
  onSeeElements?: () => void
  hasModels: boolean
  model: { status: string; errorMessage: string | null } | null
  source: { data: string | null; error: string | null; reload: () => void }
  viewport: ReturnType<typeof useModelViewport>
  bridge?: ViewerBridge
  canvasOverride?: Partial<IfcViewerCanvasProps> | null
  /** The building is drawn, but not yet in the view the reader is to see first. */
  isVeiled?: boolean
}): JSX.Element {
  const t = useTranslations(bimCopy)

  if (isLoading && !hasModels) {
    return <ModelViewportProgress phase="downloading" percent={null} />
  }
  if (error) {
    return (
      <ViewerNotice
        icon={Boxes}
        title={t('loadFailed.title')}
        description={t('loadFailed.description')}
        action={<ViewerRetry onClick={onRetry} />}
      />
    )
  }
  if (!hasModels || !model) {
    return (
      <ViewerNotice
        icon={Boxes}
        title={t('empty.title')}
        description={t('empty.description')}
        action={
          onClose ? (
            <Button type="button" size="sm" variant="secondary" onClick={onClose}>
              {t('empty.action')}
            </Button>
          ) : undefined
        }
      />
    )
  }
  if (model.status !== 'ready') {
    return (
      <ViewerNotice
        icon={Boxes}
        title={t(`status.${model.status}`)}
        description={
          model.errorMessage ??
          (model.status === 'failed' ? t('stage.readFailed') : t('stage.notReady'))
        }
      />
    )
  }
  const notice = viewportNotice(viewport, t, onSeeElements)
  if (notice) return notice
  if (source.error) {
    return (
      <ViewerNotice
        icon={MonitorX}
        title={t('viewer.unavailable.title')}
        description={t('viewer.unavailable.description')}
        detail={t('viewer.unavailable.cause.download')}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <ViewerRetry onClick={source.reload} />
            {onSeeElements && <SeeElements onSee={onSeeElements} />}
          </div>
        }
      />
    )
  }
  if (!viewport.canvasProps) {
    return <ModelViewportProgress phase="downloading" percent={null} />
  }
  return (
    <>
      <IfcViewerCanvasLazy
        {...viewport.canvasProps}
        {...canvasOverride}
        bridge={bridge}
        className={cn('duration-base ease-entrance size-full transition-opacity motion-reduce:transition-none', isVeiled && 'opacity-0')}
      />
      <ModelViewportProgress
        phase={viewport.status.phase}
        percent={viewport.status.percent}
        bytes={viewport.status.bytes}
        onCancel={viewport.download.cancel}
      />
    </>
  )
}
