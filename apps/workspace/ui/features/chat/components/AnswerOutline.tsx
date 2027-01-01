'use client'

import { type FC, type ReactNode, type RefObject, useMemo, useRef, useState } from 'react'
import { ChevronRight, TableOfContents } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PRESSABLE } from '@/components/ui/press'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { markdownHeadings, type MarkdownHeading } from '@/shared/components/MarkdownRenderer/headings'
import { OutlineProvider } from '@/shared/components/MarkdownRenderer/outline-context'
import { scrollTravel } from '@/components/motion/reduced-motion'

export const MIN_SECTIONS = 4

const CLEAR_OF_TOOLBAR = 'calc(var(--chat-toolbar-clear, 4.5rem) + 1rem)'

export const outlineHeadings = (markdown: string): MarkdownHeading[] => {
  const headings = markdownHeadings(markdown).filter((heading) => heading.level === 2 || heading.level === 3)
  const sections = headings.filter((heading) => heading.level === 2).length
  return sections >= MIN_SECTIONS ? headings : []
}

const headingElement = (scope: HTMLElement | null, id: string): HTMLElement | null =>
  Array.from(scope?.querySelectorAll<HTMLElement>('h2, h3') ?? []).find((element) => element.id === id) ?? null

export const AnswerOutline: FC<{
  markdown: string
  scopeRef: RefObject<HTMLElement | null>
  enabled: boolean
  children: ReactNode
}> = ({ markdown, scopeRef, enabled, children }) => {
  const t = useTranslations(chatCopy)
  const [open, setOpen] = useState(false)
  const headings = useMemo(() => (enabled ? outlineHeadings(markdown) : []), [enabled, markdown])
  const offered = headings.length > 0
  const touch = useMediaQuery('(pointer: coarse)')

  const sections = headings.filter((heading) => heading.level === 2).length
  const chosenRef = useRef<string | null>(null)
  const travelTo = (id: string): void => {
    const target = headingElement(scopeRef.current, id)
    if (!target) return
    target.style.scrollMarginTop = CLEAR_OF_TOOLBAR
    target.scrollIntoView({ block: 'start', behavior: scrollTravel() })
  }
  const jump = (id: string): void => {
    setOpen(false)
    if (touch) window.requestAnimationFrame(() => travelTo(id))
    else chosenRef.current = id
  }
  /** Focus going back to the entry would scroll there and stop the travel to the section. */
  const travelInsteadOfFocus = (event: Event): void => {
    const chosen = chosenRef.current
    if (chosen === null) return
    chosenRef.current = null
    event.preventDefault()
    travelTo(chosen)
  }

  const entry = (
    <button data-attr="outline-entry"
      type="button"
      onClick={touch ? () => setOpen(true) : undefined}
      data-testid="outline-entry"
      className={cn(
        'text-muted-foreground hover:text-foreground flex items-center gap-2 rounded-control text-left font-medium print:hidden',
        touch ? 'bg-muted/50 min-h-11 w-full px-3 text-sm' : 'hover:bg-hover -ml-2 h-7 pointer-coarse:min-h-11 w-fit px-2 text-xs',
        PRESSABLE,
        FOCUS_RING
      )}
    >
      <TableOfContents className={cn('shrink-0', touch ? 'size-4' : 'size-3.5')} aria-hidden />
      {touch && <span className="flex-1">{t('outline.label')}</span>}
      <span className="text-xs font-normal tabular-nums">{t('outline.count', { count: sections })}</span>
      {touch && <ChevronRight className="size-4 shrink-0" aria-hidden />}
    </button>
  )
  const list = (
    <ol className="flex flex-col">
      {headings.map((heading) => (
        <li key={heading.id}>
          <button data-attr="chat-jump"
            type="button"
            onClick={() => jump(heading.id)}
            className={cn(
              'text-foreground hover:bg-hover flex w-full items-center text-left',
              touch ? 'min-h-11 px-5 py-2' : 'min-h-8 pointer-coarse:min-h-11 rounded-control px-2 py-1 text-sm',
              heading.level === 3 ? cn('text-muted-foreground text-sm', touch ? 'pl-9' : 'pl-5') : cn('font-medium', touch && 'text-base'),
              PRESSABLE,
              FOCUS_RING
            )}
          >
            {heading.text}
          </button>
        </li>
      ))}
    </ol>
  )

  return (
    <OutlineProvider value={offered ? () => setOpen(true) : null}>
      {offered && (touch ? entry : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{entry}</PopoverTrigger>
          <PopoverContent align="start" onCloseAutoFocus={travelInsteadOfFocus} aria-label={t('outline.title')} className="max-h-[min(60dvh,var(--radix-popover-content-available-height))] w-80 overflow-y-auto p-1">
            {list}
          </PopoverContent>
        </Popover>
      ))}
      {children}
      {offered && touch && (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          closeLabel={t('outline.close')}
          data-testid="outline-sheet"
          className="max-h-[82dvh] gap-2 rounded-t-2xl px-0 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5"
        >
          <SheetHeader className="px-5 pr-14">
            <SheetTitle className="text-base">{t('outline.title')}</SheetTitle>
            <SheetDescription className="sr-only">{t('outline.description')}</SheetDescription>
          </SheetHeader>
          {list}
        </SheetContent>
      </Sheet>
      )}
    </OutlineProvider>
  )
}
