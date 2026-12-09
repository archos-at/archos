'use client'

import type { JSX } from 'react'
import { Check, CircleQuestionMark, EqualNot, EyeOff, type LucideIcon } from 'lucide-react'
import type { FindingState } from '@/lib/annotations/finding'
import { cn } from '@/lib/utils'

export const FINDING_GLYPH: Record<FindingState, LucideIcon> = {
  deviation: EqualNot,
  undecidable: CircleQuestionMark,
  met: Check,
  not_read: EyeOff,
}

export const FINDING_STROKE: Record<FindingState, string> = {
  deviation: 'border-[3.5px] border-double',
  undecidable: 'border-2 border-dotted',
  met: 'border',
  not_read: 'border-[1.5px]',
}

export const HATCH = 'repeating-linear-gradient(135deg, currentColor 0 1px, transparent 1px 7px)'

export function FindingGlyph({
  finding,
  className,
}: {
  finding: FindingState
  className?: string
}): JSX.Element {
  const Glyph = FINDING_GLYPH[finding]
  return <Glyph className={cn('size-3 shrink-0', className)} strokeWidth={2.5} aria-hidden data-finding-glyph={finding} />
}
