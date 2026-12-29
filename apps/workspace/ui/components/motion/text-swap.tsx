'use client'

import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import { useChangedWords } from './use-changed-words'

type Words = string | number

const FROM_ABOVE = { '--text-lands-from': '-0.3em' } as CSSProperties

/** Words that change where they stand. The first ones are simply there; a smaller number comes down into its place. */
export const TextSwap = ({ children: words, className }: { children: Words; className?: string }) => {
  const { moves, falls } = useChangedWords(words)
  return (
    <span
      key={String(words)}
      className={cn('inline-block max-w-full', moves && 'animate-text-lands', className)}
      style={falls ? FROM_ABOVE : undefined}
    >
      {words}
    </span>
  )
}
