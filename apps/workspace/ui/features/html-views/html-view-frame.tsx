'use client'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { composeHtmlView, HTML_VIEW_SANDBOX } from '@/lib/html-views/compose'
import {
  clampHtmlViewHeight,
  displayModeMessage,
  displayModeResult,
  HTML_VIEW_MAX_INLINE_HEIGHT,
  hostContextMessage,
  htmlViewThemeFragment,
  linkResult,
  messageResult,
  parseFrameMessage,
  type HtmlViewAppearance,
  type HtmlViewDisplayMode,
  type HtmlViewTheme,
  type HtmlViewTrust,
} from '@/lib/html-views/protocol'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { cn } from '@/lib/utils'
import { LinkConfirm } from './link-confirm'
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
  onOverflow?: (overflowing: boolean) => void
  displayMode?: HtmlViewDisplayMode
  onAsk?: (text: string) => boolean
  onRequestDisplayMode?: (mode: HtmlViewDisplayMode) => HtmlViewDisplayMode
  className?: string
}

const INITIAL_INLINE_HEIGHT = 160
const SILENT_FRAME_MS = 2500
export const VIEW_ASK_INTERVAL_MS = 2000
export const VIEW_DISPLAY_MODE_INTERVAL_MS = 1000

function frameShown(frame: HTMLIFrameElement | null): boolean {
  if (!frame || document.visibilityState === 'hidden') return false
  const rect = frame.getBoundingClientRect()
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < window.innerHeight &&
    rect.left < window.innerWidth
  )
}

function userIsActing(): boolean {
  return navigator.userActivation?.isActive ?? true
}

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
  onOverflow,
  displayMode = 'inline',
  onAsk,
  onRequestDisplayMode,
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
  const lastAsk = useRef(Number.NEGATIVE_INFINITY)
  const lastModeChange = useRef(Number.NEGATIVE_INFINITY)
  const frameTrust: HtmlViewTrust = 'html' in source ? 'agent' : trust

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

  const overflow = useEffectEvent((overflowing: boolean) => onOverflow?.(overflowing))
  const report = useEffectEvent((status: HtmlViewStatus) => onStatus?.(status))
  const escape = useEffectEvent(() => onEscape?.())
  const scriptError = useEffectEvent((message: string) => onScriptError?.(message))
  const ask = useEffectEvent((text: string): boolean => {
    const now = Date.now()
    if (!onAsk || !frameShown(frame.current) || !userIsActing()) return false
    if (now - lastAsk.current < VIEW_ASK_INTERVAL_MS) return false
    lastAsk.current = now
    return onAsk(text)
  })
  const requestDisplayMode = useEffectEvent((mode: HtmlViewDisplayMode | 'pip'): HtmlViewDisplayMode => {
    const now = Date.now()
    if (mode === 'pip' || mode === displayMode || !onRequestDisplayMode) return displayMode
    if (mode === 'fullscreen' && !userIsActing()) return displayMode
    if (now - lastModeChange.current < VIEW_DISPLAY_MODE_INTERVAL_MS) return displayMode
    lastModeChange.current = now
    return onRequestDisplayMode(mode)
  })

  useEffect(() => {
    heard.current = false
    loads.current = 0
    setStatus('loading')
    const listen = (event: MessageEvent): void => {
      const target = frame.current?.contentWindow
      if (!target || event.source !== target) return
      const message = parseFrameMessage(event.data, frameTrust)
      if (!message) return
      if (!heard.current) {
        heard.current = true
        setStatus('ready')
      }
      if (message.kind === 'size') {
        if (message.height === 0) return
        setHeight(clampHtmlViewHeight(message.height))
        overflow(layout === 'inline' && message.height > HTML_VIEW_MAX_INLINE_HEIGHT)
      }
      else if (message.kind === 'error') scriptError(message.message)
      else if (message.kind === 'key') escape()
      else if (message.kind === 'ask') sendToView(target, messageResult(message.id, ask(message.text)))
      else if (message.kind === 'display-mode')
        sendToView(target, displayModeResult(message.id, requestDisplayMode(message.mode)))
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
  }, [address, srcDoc, frameTrust])

  useEffect(() => report(status), [status])

  useEffect(() => {
    if (theme) sendToView(frame.current?.contentWindow, hostContextMessage(theme))
  }, [theme])

  useEffect(() => {
    if (frameTrust === 'agent') sendToView(frame.current?.contentWindow, displayModeMessage(displayMode))
  }, [displayMode, frameTrust])

  const loaded = (): void => {
    loads.current += 1
    if (loads.current > 1) {
      heard.current = false
      setStatus('failed')
      return
    }
    if (theme) sendToView(frame.current?.contentWindow, hostContextMessage(theme))
    if (frameTrust === 'agent') sendToView(frame.current?.contentWindow, displayModeMessage(displayMode))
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
          sandbox={HTML_VIEW_SANDBOX[frameTrust]}
          referrerPolicy="no-referrer"
          data-testid="html-view-frame"
          data-status={status}
          data-trust={frameTrust}
          data-display-mode={displayMode}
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
      {pendingLink !== null && <LinkConfirm url={pendingLink} onClose={() => setPendingLink(null)} />}
    </div>
  )
}
