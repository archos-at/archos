'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import type { HtmlViewAppearance, HtmlViewTrust } from '@/lib/html-views/protocol'
import { CodeBlock } from '@/shared/components/CodeBlock'
import { HtmlViewFrame, type HtmlViewSource, type HtmlViewStatus } from './html-view-frame'
import { claimViewFullscreen, releaseViewFullscreen } from './view-host'

export const HTML_VIEW_ZOOM = { min: 0.5, max: 2, step: 0.25 } as const

export function nextHtmlViewZoom(zoom: number, direction: 1 | -1): number {
  const next = zoom + direction * HTML_VIEW_ZOOM.step
  return Math.min(HTML_VIEW_ZOOM.max, Math.max(HTML_VIEW_ZOOM.min, next))
}

export interface HtmlViewDialogProps {
  open: boolean
  onClose: () => void
  title: string
  source: HtmlViewSource
  trust?: HtmlViewTrust
  appearance?: HtmlViewAppearance
  loadSource?: () => Promise<string>
  download?: { href: string; name: string }
  initialMode?: 'view' | 'source'
  onAsk?: (text: string) => boolean
}

type SourceText = { state: 'idle' | 'loading' | 'failed' } | { state: 'loaded'; text: string }

export function HtmlViewDialog({
  open,
  onClose,
  title,
  source,
  trust,
  appearance,
  loadSource,
  download,
  initialMode = 'view',
  onAsk,
}: HtmlViewDialogProps) {
  const t = useTranslations(commonCopy)
  const [zoom, setZoom] = useState(1)
  const [mode, setMode] = useState<'view' | 'source'>(initialMode)
  const inline = 'html' in source ? source.html : null
  const [text, setText] = useState<SourceText>({ state: 'idle' })
  const sourceKey = 'html' in source ? source.html : source.src
  const [frameState, setFrameState] = useState<{ key: string; status: HtmlViewStatus }>({
    key: sourceKey,
    status: 'loading',
  })
  const frameFailed = frameState.key === sourceKey && frameState.status === 'failed'
  const requested = useRef<{ key: string; load: unknown } | null>(null)
  const hasSource = inline !== null || loadSource !== undefined
  const percent = Math.round(zoom * 100)
  const [owner] = useState(() => ({}))
  useEffect(() => {
    if (!open) return
    claimViewFullscreen(owner)
    return () => releaseViewFullscreen(owner)
  }, [open, owner])
  const askAndClose = (text: string): boolean => {
    const accepted = onAsk?.(text) ?? false
    if (accepted) onClose()
    return accepted
  }

  useEffect(() => {
    if (!open || mode !== 'source' || inline !== null || !loadSource) return
    const last = requested.current
    if (last && last.key === sourceKey && last.load === loadSource) return
    const request = { key: sourceKey, load: loadSource }
    requested.current = request
    setText({ state: 'loading' })
    loadSource().then(
      (loaded) => {
        if (requested.current === request) setText({ state: 'loaded', text: loaded })
      },
      () => {
        if (requested.current === request) setText({ state: 'failed' })
      }
    )
  }, [open, mode, inline, loadSource, sourceKey])

  const shownSource = inline ?? (text.state === 'loaded' ? text.text : null)

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        fullScreenOnMobile
        data-testid="html-view-dialog"
        className="flex h-[92dvh] w-[min(96vw,1200px)] flex-col gap-3 overflow-hidden sm:max-w-none"
      >
        <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 pr-10">
          <DialogTitle className="min-w-0 flex-1 truncate leading-snug">{title}</DialogTitle>
          {hasSource && (
            <ToggleGroup
              type="single"
              segmented
              size="sm"
              value={mode}
              onValueChange={(value) => value && setMode(value === 'source' ? 'source' : 'view')}
              aria-label={t('htmlView.display')}
            >
              <ToggleGroupItem value="view" data-testid="html-view-mode-view">
                {t('htmlView.view')}
              </ToggleGroupItem>
              <ToggleGroupItem value="source" data-testid="html-view-mode-source">
                {t('htmlView.source')}
              </ToggleGroupItem>
            </ToggleGroup>
          )}
          <div className="flex items-center gap-1" data-testid="html-view-zoom">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('htmlView.zoomOut')}
              data-testid="html-view-zoom-out"
              disabled={mode !== 'view' || zoom <= HTML_VIEW_ZOOM.min}
              onClick={() => setZoom((value) => nextHtmlViewZoom(value, -1))}
            >
              <Minus aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="min-w-14 tabular-nums"
              aria-label={t('htmlView.zoomReset', { percent })}
              data-testid="html-view-zoom-reset"
              disabled={mode !== 'view'}
              onClick={() => setZoom(1)}
            >
              {percent} %
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('htmlView.zoomIn')}
              data-testid="html-view-zoom-in"
              disabled={mode !== 'view' || zoom >= HTML_VIEW_ZOOM.max}
              onClick={() => setZoom((value) => nextHtmlViewZoom(value, 1))}
            >
              <Plus aria-hidden />
            </Button>
          </div>
          {download && (
            <Button asChild variant="secondary" size="sm" data-testid="html-view-download">
              <a href={download.href} download={download.name}>
                <Download aria-hidden />
                {t('htmlView.download')}
              </a>
            </Button>
          )}
        </div>
        <div className="bg-background rounded-surface min-h-0 flex-1 overflow-hidden">
          {mode === 'view' ? (
            <div
              className="origin-top-left"
              style={{ zoom, width: `${100 / zoom}%`, height: `${100 / zoom}%` }}
              data-testid="html-view-stage"
              data-zoom={percent}
            >
              {frameFailed ? (
                <p
                  className="text-muted-foreground px-4 py-8 text-center text-sm"
                  role="alert"
                  data-testid="html-view-failed"
                >
                  {t('htmlView.loadFailed')}
                </p>
              ) : (
                <HtmlViewFrame
                  onStatus={(next) => setFrameState({ key: sourceKey, status: next })}
                  title={title}
                  source={source}
                  trust={trust}
                  appearance={appearance}
                  layout="fill"
                  onEscape={onClose}
                  displayMode="fullscreen"
                  onAsk={onAsk ? askAndClose : undefined}
                  onRequestDisplayMode={(mode) => {
                    if (mode === 'inline') onClose()
                    return mode
                  }}
                />
              )}
            </div>
          ) : (
            <div className="h-full overflow-auto" tabIndex={0} data-testid="html-view-source">
              {shownSource !== null ? (
                <CodeBlock value={shownSource} language="html" />
              ) : (
                <p className="text-muted-foreground py-8 text-center text-sm" role="status">
                  {text.state === 'failed'
                    ? t('htmlView.sourceFailed')
                    : t('htmlView.sourceLoading')}
                </p>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
