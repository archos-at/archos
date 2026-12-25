'use client'

import { useId, useRef, type FC, type KeyboardEvent, type MutableRefObject, type ReactNode } from 'react'
import { PRESSABLE } from '@/components/ui/press'
import { cn } from '@/lib/utils'
import { useBackCloses } from '@/hooks/use-back-closes'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { commonCopy } from '@/i18n/namespaces/common'
import { HoverPeekPanel } from '@/components/ui/hover-peek-panel'
import { dragAway } from '@/components/ui/drag-away'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useHoverPopover, type HoverPopover } from '@/hooks/use-hover-popover'
import type { SourceTint } from '@/lib/source-kinds'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import type { PeekPresentation } from './citation-card'
import { MARKER_PILL, markerTint } from './marker-pill'

/** Out of running text a marker catches a whole touch target around its pill; in a sentence it keeps to its line. */
export const OUT_OF_TEXT = 'touch-target pointer-coarse:h-6 pointer-coarse:min-w-6'
export const PENDING_LOOK = 'bg-muted text-muted-foreground'

const comingBack = new WeakSet<HTMLElement>()

export function expectFocusBack(marker: HTMLElement): void {
  comingBack.add(marker)
}

export interface ShownPeek {
  readonly presentation: PeekPresentation
  readonly dismiss: () => void
  /** Closes the peek for something that takes the focus, and starts that once the peek has let go of it. */
  readonly leaveFor: (next: () => void) => void
  /** What a press on the marker does while its peek is up; without it the press pins the peek. */
  readonly openFromMarker: MutableRefObject<(() => void) | null>
}

export const CitedMarker: FC<{
  number: number
  name: string
  description?: string
  tint: SourceTint | null
  sheetTitle: ReactNode
  inText?: boolean
  className?: string
  attr?: string
  onPress?: () => void
  /** Someone points at what this marker cites, here or on its card. */
  lit?: boolean
  onLight?: (on: boolean) => void
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>, peek: HoverPopover) => void
  children: (shown: ShownPeek) => ReactNode
}> = ({ number, name, description, tint, sheetTitle, inText = true, className, attr, onPress, lit = false, onLight, onKeyDown, children }) => {
  const t = useTranslations(chatCopy)
  const peek = useHoverPopover()
  const touch = useCoarsePointer()
  const openFromMarker = useRef<(() => void) | null>(null)
  const describedBy = useId()
  const afterSheet = useRef<(() => void) | null>(null)
  return (
    <>
      <button
        type="button"
        data-attr={attr}
        data-citation-marker={number}
        data-lit={lit || undefined}
        {...peek.triggerProps}
        onPointerEnter={(event) => {
          onLight?.(true)
          peek.triggerProps.onPointerEnter(event)
        }}
        onPointerLeave={(event) => {
          onLight?.(false)
          peek.triggerProps.onPointerLeave(event)
        }}
        onFocus={(event) => {
          if (comingBack.delete(event.currentTarget) || touch) peek.triggerProps.onPointerDown()
          else peek.triggerProps.onFocus()
        }}
        onClick={() => {
          onPress?.()
          const open = touch ? null : openFromMarker.current
          if (open) open()
          else peek.triggerProps.onClick()
        }}
        onKeyDown={onKeyDown && ((event) => onKeyDown(event, peek))}
        aria-label={t('citationPeek.markerAria', { number, label: name })}
        aria-describedby={description && describedBy}
        className={cn(
          MARKER_PILL,
          !inText && OUT_OF_TEXT,
          PRESSABLE,
          'focus-visible:ring-2 focus-visible:ring-ring/50',
          'data-lit:shadow-[0_0_0_1px_color-mix(in_oklch,var(--foreground)_60%,transparent)]',
          'hover:brightness-95 dark:hover:brightness-125',
          !tint && PENDING_LOOK,
          className
        )}
        style={tint ? markerTint(tint) : undefined}
      >
        {number}
      </button>
      {description && (
        <span id={describedBy} hidden>
          {description}
        </span>
      )}
      {touch ? (
        peek.engaged && (
          <CitationSheet
            open={peek.open}
            onOpenChange={peek.onOpenChange}
            onInteractOutside={peek.contentProps.onInteractOutside}
            title={sheetTitle}
            onReturnFocus={() => {
              const next = afterSheet.current
              afterSheet.current = null
              if (next) return next()
              const marker = peek.anchorRef.current
              if (!marker) return
              expectFocusBack(marker)
              marker.focus({ preventScroll: true })
              comingBack.delete(marker)
            }}
          >
            {children({
              presentation: 'sheet',
              dismiss: peek.dismiss,
              leaveFor: (next) => {
                afterSheet.current = next
                peek.dismiss()
              },
              openFromMarker,
            })}
          </CitationSheet>
        )
      ) : (
        <HoverPeekPanel peek={peek} className="w-80 p-3">
          {children({
            presentation: 'popover',
            dismiss: peek.dismiss,
            leaveFor: (next) => {
              peek.dismiss()
              next()
            },
            openFromMarker,
          })}
        </HoverPeekPanel>
      )}
    </>
  )
}

export const CitationSheet: FC<{
  open: boolean
  onOpenChange: (open: boolean) => void
  onInteractOutside?: (event: Event) => void
  title: ReactNode
  description?: string
  onReturnFocus: () => void
  children: ReactNode
}> = ({ open, onOpenChange, onInteractOutside, title, description, onReturnFocus, children }) => {
  const t = useTranslations(chatCopy)
  const tCommon = useTranslations(commonCopy)
  useBackCloses(open, () => onOpenChange(false))
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={tCommon('actions.close')}
        onInteractOutside={onInteractOutside}
        onTouchStart={(event) => dragAway(event, 'down', () => onOpenChange(false))}
        data-citation-sheet=""
        className="mx-auto max-h-[82dvh] max-w-xl gap-3 overflow-hidden rounded-t-[1.25rem] border-t-0 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onReturnFocus()
        }}
      >
        <span aria-hidden className="bg-muted-foreground/35 mx-auto h-1 w-9 shrink-0 rounded-full" />
        <SheetHeader className="pr-11">
          <SheetTitle className="break-words text-base leading-snug">{title}</SheetTitle>
          <SheetDescription className="sr-only">{description ?? t('citationPeek.sheetDescription')}</SheetDescription>
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  )
}
