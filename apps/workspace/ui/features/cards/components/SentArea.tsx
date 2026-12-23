'use client'

import { useCallback, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { useReducedMotion } from '@/hooks/use-reduced-motion'

/** What a yes sends, in little room: it scrolls, and says so while something is still below. */
export function SentArea({ children }: { children: ReactNode }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const calm = useReducedMotion()
  const area = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)

  const measure = useCallback(() => {
    const element = area.current
    if (element) setMore(element.scrollTop + element.clientHeight < element.scrollHeight - 1)
  }, [])
  useLayoutEffect(() => {
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    if (area.current) observer.observe(area.current)
    if (content.current) observer.observe(content.current)
    return () => observer.disconnect()
  }, [measure])

  const showNext = (): void => {
    const element = area.current
    element?.scrollBy({ top: element.clientHeight * 0.8, behavior: calm ? 'auto' : 'smooth' })
  }

  return (
    <div className="relative">
      <div
        ref={area}
        role="group"
        tabIndex={0}
        aria-label={t('call.argumentsLabel')}
        data-testid="connector-approval-sent"
        onScroll={measure}
        className={`focus-visible:ring-ring/50 max-h-[24dvh] overflow-y-auto overscroll-contain rounded-sm outline-none! focus-visible:ring-2 @min-[28rem]:max-h-[min(30dvh,16rem)] ${more ? 'scroll-fade-bottom [--scroll-fade-size:32px]' : ''}`}
      >
        <div ref={content}>{children}</div>
      </div>
      {more && (
        <button
          type="button"
          data-attr="connector-approval-more"
          onClick={showNext}
          className="bg-background text-foreground hover:bg-accent focus-visible:ring-ring/50 touch-target absolute right-0 bottom-0 flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium shadow-sm outline-none! focus-visible:ring-2"
        >
          {t('approval.more')}
          <ChevronDown aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  )
}
