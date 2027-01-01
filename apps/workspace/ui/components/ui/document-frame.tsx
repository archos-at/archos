'use client'

import { useLayoutEffect, useState, type JSX, type ReactNode, type Ref, type RefObject } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { dragAway } from '@/components/ui/drag-away'
import { useBackCloses } from '@/hooks/use-back-closes'
import { cn } from '@/lib/utils'

/** A document opened over the page: 960 px by 85 % of the window from `sm` up, the whole screen on a phone. */
export const DOCUMENT_DIALOG_FRAME =
  'flex h-dvh max-h-dvh w-full max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[85dvh] sm:max-h-[85dvh] sm:max-w-[960px] sm:rounded-overlay phone:inset-0 phone:h-dvh phone:max-h-dvh phone:max-w-none phone:translate-x-0 phone:translate-y-0 phone:rounded-none phone:border-0'

export const DOCUMENT_FRAME_ROOT = '@container bg-card relative flex h-full min-h-0 min-w-0 flex-col'

export const DOCUMENT_HEADER_PRESS = 'h-8 shrink-0 pointer-coarse:h-11'
export const DOCUMENT_HEADER_ICON = 'size-8 shrink-0 pointer-coarse:size-11'
export const DOCUMENT_HEADER_WORD = cn(DOCUMENT_HEADER_PRESS, '@max-md:w-8 @max-md:px-0 pointer-coarse:@max-md:w-11')
export const DOCUMENT_HEADER_NAME = 'text-foreground min-w-0 truncate text-sm font-medium'

export function DocumentHeader({ children, testId }: { children: ReactNode; testId?: string }): JSX.Element {
  return (
    <header
      data-testid={testId}
      data-title-bar=""
      className="flex min-h-12 shrink-0 items-center gap-3 pt-[max(0.625rem,env(safe-area-inset-top))] pr-3 pb-2.5 pl-4 @max-sm:pr-2 @max-sm:pl-3 @max-xs:pr-1 pointer-coarse:@max-md:gap-1.5"
    >
      {children}
    </header>
  )
}

export const DOCUMENT_WIDE_MIN_PX = 720

export const isWideFrame = (px: number): boolean => px >= DOCUMENT_WIDE_MIN_PX

/** Wide enough for a side panel beside the document; until measured, what `startsWide` says. */
export function useDocumentFrameWide(root: RefObject<HTMLElement | null>, startsWide: boolean): boolean {
  const [wide, setWide] = useState<boolean | null>(null)
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const measure = () => {
      if (element.clientWidth > 0) setWide(isWideFrame(element.clientWidth))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [root])
  return wide ?? startsWide
}

/** A document's one side panel: beside it when the frame is wide, a sheet over its foot when narrow, never across the window. */
export function DocumentSidePanel({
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
  useBackCloses(!side, onClose)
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
      onTouchStart={side ? undefined : (event) => dragAway(event, 'down', onClose)}
      className={cn(
        'bg-card flex min-h-0 flex-col',
        side
          ? 'border-base animate-arrive w-[320px] shrink-0 border-l motion-reduce:animate-none'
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
