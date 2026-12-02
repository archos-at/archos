'use client'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { composeHtmlView, HTML_VIEW_SANDBOX } from '@/lib/html-views/compose'
import {
  clampHtmlViewHeight,
  hostContextMessage,
  htmlViewThemeFragment,
  linkResult,
  parseFrameMessage,
  type HtmlViewAppearance,
  type HtmlViewTheme,
  type HtmlViewTrust,
} from '@/lib/html-views/protocol'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { cn } from '@/lib/utils'
import { useHtmlViewTheme } from './use-html-view-theme'

export type HtmlViewSource = { src: string } | { html: string }

export type HtmlViewStatus = 'loading' | 'ready' | 'failed'

export interface HtmlViewFrameProps {
  title: string
  source: HtmlViewSource
  trust?: HtmlViewTrust
  layout?: 'inline' | 'fill'
  appearance?: HtmlViewAppearance
  onEscape?: () => void
  onScriptError?: (message: string) => void
  onStatus?: (status: HtmlViewStatus) => void
  className?: string
}

const INITIAL_INLINE_HEIGHT = 160
const SILENT_FRAME_MS = 2500

function sendToView(target: Window | null | undefined, message: unknown): void {
  // nosemgrep: javascript.browser.security.wildcard-postmessage-configuration.wildcard-postmessage-configuration -- a sandboxed view has an opaque origin no target origin can name; it is reached only through its own contentWindow and carries no secret
  target?.postMessage(message, '*')
}

export function HtmlViewFrame({
  title,
  source,
  trust = 'agent',
  layout = 'inline',
  appearance,
  onEscape,
  onScriptError,
  onStatus,
  className,
}: HtmlViewFrameProps) {
  const t = useTranslations(commonCopy)
  const scope = useRef<HTMLDivElement>(null)
  const [, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const theme = useHtmlViewTheme(scope, appearance)
  const frame = useRef<HTMLIFrameElement>(null)
  const heard = useRef(false)
  const silence = useRef<number | null>(null)
  const [height, setHeight] = useState(INITIAL_INLINE_HEIGHT)
  const [firstTheme, setFirstTheme] = useState<HtmlViewTheme | null>(null)
  if (theme && !firstTheme) setFirstTheme(theme)
  const [status, setStatus] = useState<HtmlViewStatus>('loading')
  const [pendingLink, setPendingLink] = useState<string | null>(null)
  const loads = useRef(0)

  const src = 'src' in source ? source.src : null
  const html = 'html' in source ? source.html : null
  const address = useMemo(
    () => (src === null || !firstTheme ? null : `${src}${htmlViewThemeFragment(firstTheme)}`),
    [src, firstTheme]
  )
  const srcDoc = useMemo(
    () =>
      html === null || !firstTheme
        ? null
        : composeHtmlView(html, { trust: 'agent', theme: firstTheme, embedPolicy: true }),
    [html, firstTheme]
  )

  const report = useEffectEvent((status: HtmlViewStatus) => onStatus?.(status))
  const escape = useEffectEvent(() => onEscape?.())
  const scriptError = useEffectEvent((message: string) => onScriptError?.(message))

  useEffect(() => {
    heard.current = false
    loads.current = 0
    setStatus('loading')
    const listen = (event: MessageEvent): void => {
      const target = frame.current?.contentWindow
      if (!target || event.source !== target) return
      const message = parseFrameMessage(event.data)
      if (!message) return
      if (!heard.current) {
        heard.current = true
        setStatus('ready')
      }
      if (message.kind === 'size') setHeight(clampHtmlViewHeight(message.height))
      else if (message.kind === 'error') scriptError(message.message)
      else if (message.kind === 'key') escape()
      else {
        setPendingLink((pending) => pending ?? message.url)
        sendToView(target, linkResult(message.id))
      }
    }
    window.addEventListener('message', listen)
    return () => {
      window.removeEventListener('message', listen)
      if (silence.current !== null) window.clearTimeout(silence.current)
    }
  }, [address, srcDoc])

  useEffect(() => report(status), [status])

  useEffect(() => {
    if (theme) sendToView(frame.current?.contentWindow, hostContextMessage(theme))
  }, [theme])

  const loaded = (): void => {
    loads.current += 1
    if (loads.current > 1) {
      heard.current = false
      setStatus('failed')
      return
    }
    if (theme) sendToView(frame.current?.contentWindow, hostContextMessage(theme))
    if (silence.current !== null) window.clearTimeout(silence.current)
    silence.current = window.setTimeout(() => {
      if (!heard.current) setStatus('failed')
    }, SILENT_FRAME_MS)
  }

  return (
    <div ref={scope} className="contents" data-testid="html-view-scope">
      {(address === null && srcDoc === null) || status === 'failed' ? null : (
        <iframe
          ref={frame}
          title={t('htmlView.frameTitle', { title })}
          sandbox={HTML_VIEW_SANDBOX[html === null ? trust : 'agent']}
          referrerPolicy="no-referrer"
          data-testid="html-view-frame"
          data-status={status}
          data-trust={html === null ? trust : 'agent'}
          {...(address !== null ? { src: address } : { srcDoc: srcDoc ?? '' })}
          onLoad={loaded}
          className={cn(
            'block w-full border-0 bg-transparent',
            layout === 'fill' && 'h-full',
            className
          )}
          style={{
            colorScheme: firstTheme?.appearance,
            ...(layout === 'inline' ? { height } : {}),
          }}
        />
      )}
      {pendingLink !== null && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setPendingLink(null)}
          title={t('htmlView.linkTitle')}
          description={t('htmlView.linkDescription', { host: linkHost(pendingLink) })}
          confirmLabel={t('htmlView.linkOpen')}
          cancelLabel={t('actions.cancel')}
          tone="warning"
          confirmTestId="html-view-link-open"
          onConfirm={() => {
            window.open(pendingLink, '_blank', 'noopener,noreferrer')
            setPendingLink(null)
          }}
        >
          <p className="text-muted-foreground font-mono text-xs break-all">{pendingLink}</p>
        </ConfirmDialog>
      )}
    </div>
  )
}

function linkHost(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'mailto:' ? parsed.pathname : parsed.host
  } catch {
    return url
  }
}
