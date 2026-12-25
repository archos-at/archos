'use client'

import { useState } from 'react'
import { fitForPageTitle } from '@/lib/pages/page-limits'
import { typedOn } from '../lib/open-pages'
import { isUntitled } from '../lib/page-place'
import type { StarterMoves } from '../lib/starter-in-text'

/** A page without a title takes the one its starter proposes, and gives it back with the text unless somebody has named the page since. */
export function useStarterTitle(documentId: string, rename: (name: string) => Promise<string>): StarterMoves {
  const [moves] = useState((): StarterMoves => {
    let named: { before: string; given: string } | null = null
    let earlier = Promise.resolve()
    const inTurn = (step: () => Promise<void>): void => void (earlier = earlier.then(step))
    return {
      onStarted: (title) =>
        inTurn(async () => {
          const before = typedOn(documentId).title ?? ''
          named = isUntitled(before) ? { before, given: await rename(fitForPageTitle(title)) } : null
        }),
      onTakenBack: () =>
        inTurn(async () => {
          if (named && typedOn(documentId).title === named.given) await rename(named.before)
          named = null
        }),
    }
  })
  return moves
}
