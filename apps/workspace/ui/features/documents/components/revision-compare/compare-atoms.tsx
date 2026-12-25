'use client'

import type { JSX, ReactNode } from 'react'
import { forwardRef } from 'react'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { SectionLabel } from '@/components/ui/section-label'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { NEWER_INK, OLDER_INK, UNCHANGED_INK, rgbCss, type Rgb } from './lib/tint'

export function Swatch({ ink }: { ink: Rgb }): JSX.Element {
  return <span aria-hidden className="ring-border size-3 shrink-0 rounded-[3px] ring-1" style={{ background: rgbCss(ink) }} />
}

export function SwatchLabel({ ink, children, title }: { ink: Rgb; children: ReactNode; title?: string }): JSX.Element {
  return (
    <li className="text-foreground flex items-center gap-1.5" title={title}>
      <Swatch ink={ink} />
      {children}
    </li>
  )
}

export function SheetTag({ side, label, name }: { side: 'left' | 'right'; label: string; name: string }): JSX.Element {
  return (
    <span
      data-testid={`sheet-tag-${side}`}
      className={cn(
        'pointer-events-none absolute top-3 z-[5] flex max-w-[calc(50%-0.75rem)] min-w-0 items-center gap-1.5 overflow-hidden rounded-control bg-[var(--compare-paper-ink)] px-1.5 py-0.5 text-xs text-[var(--compare-paper)] shadow-sm',
        side === 'left' ? 'left-3' : 'right-3',
      )}
    >
      <span className="shrink-0 font-medium">{label}</span>
      {/* Cut at the START, not the middle: a tag on a small sheet has room
          for a dozen characters, and a middle cut there left „G…ss_1OG_B.pdf"
          reading as „Gss". The end is the part that tells the two apart. */}
      <span dir="rtl" className="min-w-0 truncate text-left opacity-80" title={name}>
        <bdi dir="ltr">{name}</bdi>
      </span>
    </span>
  )
}

export const PaperSheet = forwardRef<HTMLDivElement, { width: number; height: number; children: ReactNode }>(
  function PaperSheet({ width, height, children }, ref) {
    return (
      <div
        ref={ref}
        data-compare-paper=""
        className="ring-border relative isolate m-auto shrink-0 bg-[var(--compare-paper)] shadow-sm ring-1"
        style={{ width, height }}
      >
        {children}
      </div>
    )
  },
)

export function PaneCaption({ caption, name, tail }: { caption: string; name: string; tail?: number }): JSX.Element {
  return (
    <div className="flex h-7 min-w-0 items-center gap-2 px-4">
      <SectionLabel className="shrink-0">{caption}</SectionLabel>
      <MiddleTruncate text={name} tail={tail} className="text-foreground text-xs" />
    </div>
  )
}

export function StageBar({ children, className }: { children: ReactNode; className?: string }): JSX.Element {
  return (
    <div
      data-testid="compare-stage-bar"
      className={cn('flex min-h-11 flex-wrap items-center gap-x-5 gap-y-1.5 border-t px-4 py-1.5 text-sm', className)}
    >
      {children}
    </div>
  )
}

export function OverlayLegend({ older, newer }: { older: string; newer: string }): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label={t('compare.legendLabel')} data-testid="compare-legend">
      <SwatchLabel ink={OLDER_INK} title={older}>
        {t('compare.legendOlder')}
      </SwatchLabel>
      <SwatchLabel ink={NEWER_INK} title={newer}>
        {t('compare.legendNewer')}
      </SwatchLabel>
      <SwatchLabel ink={UNCHANGED_INK}>{t('compare.legendUnchanged')}</SwatchLabel>
    </ul>
  )
}
