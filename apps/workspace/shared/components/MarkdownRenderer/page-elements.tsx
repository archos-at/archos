'use client'

import type { ReactNode } from 'react'
import type { Element } from 'hast'
import { Info, Lightbulb, Megaphone, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { FILE_CARD_DIRECTIVE, calloutTone, type CalloutTone } from '@/lib/text/page-directives'
import { cn } from '@/lib/utils'

interface NodeProps {
  node?: Element
  children?: ReactNode
}

export const CALLOUT_LOOK: Record<CalloutTone, { icon: LucideIcon; ink: string }> = {
  note: { icon: Info, ink: 'text-muted-foreground' },
  tip: { icon: Lightbulb, ink: 'text-success' },
  warning: { icon: TriangleAlert, ink: 'text-warning' },
  important: { icon: Megaphone, ink: 'text-destructive' },
}

export function Callout({ node, children }: NodeProps) {
  const t = useTranslations(pagesCopy)
  const tone = calloutTone(String(node?.properties.dataTone ?? ''))
  const { icon: Icon, ink } = CALLOUT_LOOK[tone]
  const word = t(`callout.tones.${tone}`)
  return (
    <div
      role="note"
      aria-label={word}
      data-testid="markdown-callout"
      data-tone={tone}
      className="bg-desk rounded-surface my-4 flex break-inside-avoid gap-2.5 px-3.5 py-3"
    >
      <Icon aria-hidden className={cn('mt-px size-4 shrink-0', ink)} />
      <div className="min-w-0 flex-1 [&>*:last-child]:mb-0">
        <span aria-hidden data-word={word} className={cn('mb-1 block text-xs font-medium before:content-[attr(data-word)]', ink)} />
        {children}
      </div>
    </div>
  )
}

export function Columns({ node, children }: NodeProps) {
  const count = Number(node?.properties.dataCount)
  return (
    <div className="@container my-4">
      <div
        data-testid="markdown-columns"
        data-count={count}
        className={cn(
          'grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-4',
          count === 2 && '@md:grid-cols-2',
          count === 3 && '@xl:grid-cols-3',
          count === 4 && '@md:grid-cols-2 @2xl:grid-cols-4'
        )}
      >
        {children}
      </div>
    </div>
  )
}

export function Column({ children }: NodeProps) {
  return <div className="min-w-0 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
}

export function UntitledCard({ node }: NodeProps) {
  const t = useTranslations(pagesCopy)
  return <>{t(node?.properties.dataCard === FILE_CARD_DIRECTIVE ? 'card.file' : 'untitled')}</>
}
