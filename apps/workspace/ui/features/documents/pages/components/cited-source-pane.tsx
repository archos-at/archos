'use client'

import { useEffect, useRef, type JSX, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DOCUMENT_FRAME_ROOT, DOCUMENT_HEADER_ICON, DOCUMENT_HEADER_NAME, DocumentHeader } from '@/components/ui/document-frame'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'

/** A cited source beside the sheet of the page, as tall as the view and staying in sight while the page scrolls. */
export function CitedSourcePane({
  beside,
  height,
  title,
  href,
  onClose,
  children,
}: {
  beside: HTMLElement
  height: number
  title: string
  href: string | null
  onClose: () => void
  children: ReactNode
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const tCommon = useTranslations(commonCopy)
  const pane = useRef<HTMLElement>(null)
  useEffect(() => pane.current?.focus({ preventScroll: true }), [])
  return createPortal(
    <aside
      ref={pane}
      tabIndex={-1}
      aria-label={t('citations.beside', { title })}
      style={{ height }}
      className={cn(DOCUMENT_FRAME_ROOT, 'animate-arrive rounded-surface sticky top-4 h-auto w-[45%] max-w-[640px] min-w-[400px] shrink-0 self-start overflow-hidden shadow-md outline-none!')}
      data-testid="cited-source-pane"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        onClose()
      }}
    >
      <DocumentHeader>
        <h2 className={cn(DOCUMENT_HEADER_NAME, 'flex flex-1 leading-normal')}>
          <MiddleTruncate text={title} />
        </h2>
        {href && (
          <Button asChild variant="ghost" size="icon" className={DOCUMENT_HEADER_ICON} data-attr="page-source-whole">
            <a href={href} target="_blank" rel="noopener" aria-label={t('citations.openWhole')} title={t('citations.openWhole')}>
              <ExternalLink className="size-4" aria-hidden />
            </a>
          </Button>
        )}
        <Button type="button" variant="ghost" size="icon" className={DOCUMENT_HEADER_ICON} aria-label={tCommon('actions.close')} data-attr="page-source-close" data-testid="cited-source-close" onClick={onClose}>
          <X className="size-4" aria-hidden />
        </Button>
      </DocumentHeader>
      {children}
    </aside>,
    beside
  )
}
