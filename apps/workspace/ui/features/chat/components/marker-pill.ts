import type { CSSProperties } from 'react'
import type { SourceTint } from '@/lib/source-kinds'

export const MARKER_PILL =
  'mx-0.5 inline-flex h-5 min-w-5 items-center justify-center whitespace-nowrap rounded-control px-1.5 align-[1px] text-xs font-semibold leading-none tabular-nums'

export const markerTint = (tint: SourceTint): CSSProperties => ({
  backgroundColor: `var(--source-${tint}-tint, var(--muted))`,
  color: `var(--source-${tint}-text, var(--muted-foreground))`,
})
