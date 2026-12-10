'use client'

import type { JSX, KeyboardEvent, ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ViewDetailsContent } from './view-details-content'
import type { DocumentViewState } from './use-document-view-state'

export function ViewDetails({ state, detailsLead }: { state: DocumentViewState; detailsLead?: ReactNode }): JSX.Element | null {
  const panel = useRef<HTMLElement | null>(null)
  const { detailsOpen, file, layout, setDetailsOpen, t } = state
  useEffect(() => {
    if (detailsOpen) panel.current?.focus({ preventScroll: true })
  }, [detailsOpen])
  if (!detailsOpen) return null
  const side = layout.width === 'wide'
  const close = () => {
    setDetailsOpen(false)
    requestAnimationFrame(() =>
      panel.current?.closest('[data-testid="document-view"]')?.querySelector<HTMLElement>('[data-testid="document-view-details-toggle"]')?.focus(),
    )
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  return (
    <section
      ref={panel}
      id={`document-details-${file.id}`}
      tabIndex={-1}
      aria-label={t('preview.view.details')}
      data-testid="document-details"
      data-shape={side ? 'side' : 'sheet'}
      onKeyDown={onKeyDown}
      className={cn(
        'bg-card flex min-h-0 flex-col outline-none',
        side
          ? 'border-base w-[320px] shrink-0 border-l'
          : 'border-base absolute inset-x-0 bottom-0 z-30 max-h-[min(70%,36rem)] rounded-t-overlay border-t shadow-lg animate-in slide-in-from-bottom-4 fade-in-0 duration-base ease-entrance motion-reduce:animate-none',
      )}
    >
      {!side && <span aria-hidden className="bg-border mx-auto mt-2 h-1 w-9 shrink-0 rounded-full" />}
      <div className="flex shrink-0 items-center gap-2 pt-2 pr-2 pb-1 pl-4">
        <h3 className="text-foreground min-w-0 flex-1 text-sm font-medium">{t('preview.view.details')}</h3>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 pointer-coarse:size-11"
          onClick={close}
          aria-label={t('preview.view.closeDetails')}
          data-testid="document-details-close"
        >
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="scroll-fade-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <ViewDetailsContent state={state} detailsLead={detailsLead} />
      </div>
    </section>
  )
}
