'use client'

import { useState } from 'react'
import { Maximize2, MoreHorizontal, TriangleAlert } from 'lucide-react'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import type { HtmlViewAppearance, HtmlViewTrust } from '@/lib/html-views/protocol'
import { cn } from '@/lib/utils'
import { HtmlViewDialog } from './html-view-dialog'
import { HtmlViewFrame, type HtmlViewSource, type HtmlViewStatus } from './html-view-frame'

export interface HtmlViewProps {
  title: string
  source: HtmlViewSource
  trust?: HtmlViewTrust
  layout?: 'inline' | 'fill'
  appearance?: HtmlViewAppearance
  loadSource?: () => Promise<string>
  download?: { href: string; name: string }
  actions?: readonly ActionMenuEntry[]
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
  actions,
  className,
}: HtmlViewProps) {
  const t = useTranslations(commonCopy)
  const [expanded, setExpanded] = useState(false)
  const [status, setStatus] = useState<HtmlViewStatus>('loading')
  const [scriptError, setScriptError] = useState<string | null>(null)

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
        <p
          className="text-muted-foreground px-4 py-8 text-center text-sm"
          role="alert"
          data-testid="html-view-failed"
        >
          {t('htmlView.loadFailed')}
        </p>
      ) : (
        <HtmlViewFrame
          title={title}
          source={source}
          trust={trust}
          layout={layout}
          appearance={appearance}
          onStatus={setStatus}
          onScriptError={setScriptError}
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
            onClick={() => setExpanded(true)}
          >
            <Maximize2 aria-hidden />
          </Button>
          {actions && actions.length > 0 && (
            <ActionMenu
              mode="dropdown"
              align="end"
              entries={actions}
              trigger={
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={t('htmlView.more', { title })}
                  data-testid="html-view-more"
                >
                  <MoreHorizontal aria-hidden />
                </Button>
              }
            />
          )}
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
      {expanded && (
        <HtmlViewDialog
          open
          onClose={() => setExpanded(false)}
          title={title}
          source={source}
          trust={trust}
          appearance={appearance}
          loadSource={loadSource}
          download={download}
        />
      )}
    </div>
  )
}
