import type { JSX, ReactNode } from 'react'

import { useLocale } from '@/i18n'
import { cn } from '@/lib/utils'
import { SectionLabel } from './section-label'
import { SegmentMeter, ToneSwatch, type MeterTone } from './segment-meter'

export type FileGlyphState = 'full' | 'part' | 'empty' | 'missing' | 'skipped'

export interface FilePart {
  key: string
  count: number
  label: string
  state: FileGlyphState
}

export const MAX_GLYPHS = 40

const GLYPH: Record<FileGlyphState, string> = {
  full: 'border border-foreground bg-foreground',
  part: 'border border-foreground bg-[linear-gradient(to_top,var(--muted-foreground)_45%,transparent_45%)]',
  empty: 'border border-strong',
  missing: 'border border-warning bg-warning',
  skipped: 'border border-dashed border-strong',
}

const TONE: Record<FileGlyphState, MeterTone> = { full: 'solid', part: 'ink', empty: 'inkSoft', missing: 'warning', skipped: 'inkSoft' }

/** How many of the files are where: one sheet per file while they can be counted, a bar with its legend beyond that. */
export function FileFigure({
  heading,
  value,
  of,
  parts,
  label,
  legend,
  compact = false,
  className,
}: {
  heading?: string
  value: string
  of: ReactNode
  parts: readonly FilePart[]
  label: string
  legend?: boolean
  compact?: boolean
  className?: string
}): JSX.Element {
  const { locale } = useLocale()
  const drawn = parts.filter((part) => part.count > 0)
  const total = drawn.reduce((sum, part) => sum + part.count, 0)
  const single = total <= MAX_GLYPHS
  return (
    <div className={className} data-slot="file-figure">
      {heading && <SectionLabel as="h2">{heading}</SectionLabel>}
      <p className={cn('flex flex-wrap items-baseline gap-x-3', heading && 'mt-4')}>
        <span className={cn('font-medium leading-none tabular-nums', compact ? 'text-5xl' : 'text-6xl')}>{value}</span>
        <span className={cn('text-muted-foreground', compact ? 'text-foreground text-lg' : 'text-xl')}>{of}</span>
      </p>
      {single ? (
        <div role="img" aria-label={label} className="mt-5 flex flex-wrap gap-1">
          {drawn.flatMap((part) =>
            Array.from({ length: part.count }, (_, index) => (
              <span
                key={`${part.key}-${index}`}
                data-state={part.state}
                className={cn('rounded-[2px] rounded-tr-[5px]', compact ? 'h-7 min-w-2 max-w-7 flex-1' : 'h-5 w-3.5', GLYPH[part.state])}
              />
            ))
          )}
        </div>
      ) : (
        <SegmentMeter
          className="mt-5 h-3"
          label={label}
          segments={drawn.map((part) => ({ key: part.key, value: part.count, tone: TONE[part.state] }))}
        />
      )}
      {(legend ?? !single) && (
        <ul className="mt-3.5 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
          {drawn.map((part) => (
            <li key={part.key} className="flex items-center gap-2" data-part={part.key}>
              <ToneSwatch tone={TONE[part.state]} />
              <span className="font-medium tabular-nums">{part.count.toLocaleString(locale)}</span>
              <span className="text-muted-foreground">{part.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function NoNeedToWait({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <div className="bg-desk rounded-surface border px-[18px] py-4 text-sm">
      <p className="text-[15px] font-medium">{title}</p>
      <p className="text-muted-foreground mt-1 text-pretty">{children}</p>
    </div>
  )
}

export function FileKind({ name }: { name: string }): JSX.Element {
  const dot = name.lastIndexOf('.')
  return (
    <span className="text-muted-foreground w-10 shrink-0 truncate text-[11px] font-semibold uppercase tracking-[0.04em]">
      {dot > 0 ? name.slice(dot + 1) : '–'}
    </span>
  )
}
