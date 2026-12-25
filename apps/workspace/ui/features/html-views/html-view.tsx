'use client'

import { useEffect, useState } from 'react'
import { Code, Maximize2, TriangleAlert } from 'lucide-react'
import { WhileOpen } from '@/components/ui/while-open'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import type {
  HtmlViewAppearance,
  HtmlViewDisplayMode,
  HtmlViewTrust,
} from '@/lib/html-views/protocol'
import { cn } from '@/lib/utils'
import { HtmlViewDialog } from './html-view-dialog'
import { HtmlViewFrame, type HtmlViewSource, type HtmlViewStatus } from './html-view-frame'
import { claimViewFullscreen, releaseViewFullscreen, useHtmlViewAsk } from './view-host'

export interface HtmlViewProps {
  title: string
  source: HtmlViewSource
  trust?: HtmlViewTrust
  layout?: 'inline' | 'fill'
  appearance?: HtmlViewAppearance
  loadSource?: () => Promise<string>
  download?: { href: string; name: string }
  onShowSource?: () => void
  className?: string
}

export function HtmlView({
  title,
  source,
  trust,
  layout = 'inline',
  appearance,
  loadSource,
  download,
  onShowSource,
  className,
}: HtmlViewProps) {
  const t = useTranslations(commonCopy)
  const [expanded, setExpanded] = useState<false | 'view' | 'source'>(false)
  const [overflowing, setOverflowing] = useState(false)
  const [owner] = useState(() => ({}))
  const askInChat = useHtmlViewAsk()
  const ask = 'html' in source || trust !== 'foreign' ? askInChat : null
  useEffect(() => {
    if (!expanded) return
    claimViewFullscreen(owner)
    return () => releaseViewFullscreen(owner)
  }, [expanded, owner])
  const requestDisplayMode = (mode: HtmlViewDisplayMode): HtmlViewDisplayMode => {
    if (expanded) return 'fullscreen'
    if (mode === 'inline' || !claimViewFullscreen(owner)) return 'inline'
    setExpanded('view')
    return 'fullscreen'
  }
  const sourceKey = 'html' in source ? source.html : source.src
  const [state, setState] = useState<{
    key: string
    status: HtmlViewStatus
    scriptError: string | null
  }>({ key: sourceKey, status: 'loading', scriptError: null })
  const current =
    state.key === sourceKey
      ? state
      : { key: sourceKey, status: 'loading' as const, scriptError: null }
  const { status, scriptError } = current
  if (state.key !== sourceKey) setState(current)
  const setStatus = (next: HtmlViewStatus) =>
    setState((prev) => ({ ...(prev.key === sourceKey ? prev : current), status: next }))
  const setScriptError = (message: string | null) =>
    setState((prev) => ({ ...(prev.key === sourceKey ? prev : current), scriptError: message }))
  const showSource = onShowSource ?? (loadSource ? () => setExpanded('source') : undefined)
  const sourceButton = showSource && (
    <Button
      variant="secondary"
      size="icon"
      aria-label={t('htmlView.showSource')}
      title={t('htmlView.showSource')}
      data-testid="html-code-fence-source"
      onClick={showSource}
    >
      <Code aria-hidden />
    </Button>
  )

  return (
    <div
      className={cn(
        'group/html-view relative min-w-0',
        layout === 'fill' && 'size-full',
        className
      )}
      data-testid="html-view"
      data-status={status}
    >
      {status === 'failed' ? (
        <div className="flex flex-col items-center gap-3 px-4 py-8">
          <p
            className="text-muted-foreground text-center text-sm"
            role="alert"
            data-testid="html-view-failed"
          >
            {t('htmlView.loadFailed')}
          </p>
          {sourceButton}
        </div>
      ) : (
        <HtmlViewFrame
          title={title}
          source={source}
          trust={trust}
          layout={layout}
          appearance={appearance}
          onStatus={setStatus}
          onScriptError={setScriptError}
          onOverflow={setOverflowing}
          displayMode={expanded ? 'fullscreen' : 'inline'}
          onAsk={!expanded && ask ? ask : undefined}
          onRequestDisplayMode={requestDisplayMode}
        />
      )}
      {status === 'loading' && (
        <span className="sr-only" role="status">
          {t('htmlView.loading')}
        </span>
      )}
      {status === 'ready' && (
        <div
          className={cn(
            'duration-quick absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity ease-out motion-reduce:transition-none',
            'group-focus-within/html-view:opacity-100 group-hover/html-view:opacity-100 pointer-coarse:opacity-100'
          )}
        >
          <Button
            variant="secondary"
            size="icon"
            aria-label={t('htmlView.fullscreenName', { title })}
            title={t('htmlView.fullscreen')}
            data-testid="html-view-fullscreen"
            onClick={() => setExpanded('view')}
          >
            <Maximize2 aria-hidden />
          </Button>
          {sourceButton}
        </div>
      )}
      {status === 'ready' && overflowing && layout === 'inline' && (
        <div
          className="border-hairline flex justify-center border-t py-2"
          data-testid="html-view-overflow"
        >
          <Button
            variant="ghost"
            size="sm"
            data-testid="html-view-expand"
            onClick={() => setExpanded('view')}
          >
            <Maximize2 aria-hidden />
            {t('htmlView.showAll')}
          </Button>
        </div>
      )}
      {scriptError && status === 'ready' && trust !== 'foreign' && (
        <p
          className="bg-signal-error-tint text-destructive rounded-control absolute bottom-2 left-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 px-2 py-0.5 text-xs"
          title={scriptError}
          data-testid="html-view-error"
        >
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{t('htmlView.scriptError')}</span>
        </p>
      )}
      <WhileOpen value={expanded}>
        {(mode, open) => (
          <HtmlViewDialog
            open={open}
            initialMode={mode}
            onClose={() => setExpanded(false)}
            title={title}
            source={source}
            trust={trust}
            appearance={appearance}
            loadSource={loadSource}
            download={download}
            onAsk={ask ?? undefined}
          />
        )}
      </WhileOpen>
    </div>
  )
}
