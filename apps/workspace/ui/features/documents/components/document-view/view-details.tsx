'use client'

import type { JSX, ReactNode, Ref } from 'react'
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ViewDetailsContent } from './view-details-content'
import type { DocumentViewState } from './use-document-view-state'

export function ViewDetails({ state, detailsLead }: { state: DocumentViewState; detailsLead?: ReactNode }): JSX.Element | null {
  const { closeDetails, detailsOpen, detailsPanel, file, layout, t } = state
  useEffect(() => {
    const panel = detailsPanel.current
    if (detailsOpen && panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
  }, [detailsOpen, detailsPanel])
  if (!detailsOpen) return null
  return (
    <ViewSidePanel
      panelRef={detailsPanel}
      id={`document-details-${file.id}`}
      side={layout.width === 'wide'}
      label={t('preview.view.details')}
      heading={t('preview.view.details')}
      onClose={closeDetails}
      closeLabel={t('preview.view.closeDetails')}
      testId="document-details"
    >
      <ViewDetailsContent state={state} detailsLead={detailsLead} />
    </ViewSidePanel>
  )
}

/** The view's one side panel: beside the plan when the view is wide, a sheet over its foot when narrow, never across the window. */
export function ViewSidePanel({
  panelRef,
  id,
  side,
  label,
  heading,
  sub,
  onClose,
  closeLabel,
  testId,
  children,
}: {
  panelRef?: Ref<HTMLElement>
  id: string
  side: boolean
  label: string
  heading: ReactNode
  sub?: ReactNode
  onClose: () => void
  closeLabel: string
  testId: string
  children: ReactNode
}): JSX.Element {
  return (
    <section
      ref={panelRef}
      id={id}
      tabIndex={-1}
      data-focus-start=""
      aria-label={label}
      data-testid={testId}
      data-shape={side ? 'side' : 'sheet'}
      data-stage-cover={side ? undefined : ''}
      className={cn(
        'bg-card flex min-h-0 flex-col outline-none',
        side
          ? 'border-base w-[320px] shrink-0 border-l'
          : 'border-base absolute inset-x-0 bottom-0 z-30 max-h-[min(70%,36rem)] rounded-t-overlay border-t shadow-lg animate-in slide-in-from-bottom-4 fade-in-0 duration-base ease-entrance motion-reduce:animate-none',
      )}
    >
      {!side && <span aria-hidden className="bg-border mx-auto mt-2 h-1 w-9 shrink-0 rounded-full" />}
      <div className="flex shrink-0 items-start gap-2 pt-2 pr-2 pb-1 pl-4">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1.5">
          <h3 className="text-foreground min-w-0 text-sm font-medium">{heading}</h3>
          {sub && <p className="text-muted-foreground min-w-0 text-xs">{sub}</p>}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 pointer-coarse:size-11"
          onClick={onClose}
          aria-label={closeLabel}
          data-testid={`${testId}-close`}
        >
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="scroll-fade-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </section>
  )
}
