'use client'

import { type ReactNode } from 'react'

import { cn } from '@/lib/utils'

import type { DocumentKind } from '../../document-kind'
import { DocumentKindThumbnail } from '../document-kind-thumbnail'

export function PageMock({
  caption,
  action,
  skeleton,
  kind,
}: {
  caption?: string
  action?: ReactNode
  skeleton?: boolean
  kind?: DocumentKind
}) {
  return (
    <div className="bg-background h-fit min-h-[320px] w-full max-w-[520px] rounded-surface p-7 shadow-lg">
      <div className="flex items-baseline justify-between border-b pb-2.5">
        <div className="space-y-1.5">
          <div className={cn('h-[9px] w-28 rounded-surface', skeleton ? 'bg-muted' : 'bg-muted/50')} />
          <div
            className={cn('h-[6px] w-16 rounded-surface', skeleton ? 'bg-muted/70' : 'bg-muted/40')}
          />
        </div>
        <div className={cn('h-[6px] w-12 rounded-surface', skeleton ? 'bg-muted/70' : 'bg-muted/40')} />
      </div>
      <div className="mt-3.5 flex h-[260px] flex-col items-center justify-center gap-3 rounded border border-dashed px-6 text-center">
        {!skeleton && kind && (
          <DocumentKindThumbnail kind={kind} className="text-muted-foreground/45 h-16 w-24" />
        )}
        {caption && (
          <p className="text-muted-foreground max-w-[80%] text-balance text-xs leading-relaxed">
            {caption}
          </p>
        )}
        {action}
      </div>
      {skeleton && (
        <div className="mt-3.5 space-y-1.5">
          <div className="bg-muted h-[7px] w-3/5 rounded" />
          <div className="bg-muted h-[7px] w-1/2 rounded" />
          <div className="bg-muted h-[7px] w-[55%] rounded" />
        </div>
      )}
    </div>
  )
}

/** The first page's place before it is known, as `PdfDocumentView` draws it, so the sheet stands there once and is only written on. */
export function PageAhead() {
  return <div aria-hidden className="ring-border absolute inset-x-3 top-4 aspect-[1/1.4142] bg-white shadow-sm ring-1" />
}
