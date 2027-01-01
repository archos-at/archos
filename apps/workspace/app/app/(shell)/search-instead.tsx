'use client'

import type { JSX } from 'react'
import { Search } from 'lucide-react'

import { useShellOverlays } from '@/components/shell/shell-overlays'
import { Button } from '@/components/ui/button'

export function SearchInstead({ label }: { label: string }): JSX.Element {
  const openPalette = useShellOverlays((state) => state.openPaletteByPointer)
  return (
    <Button type="button" onClick={openPalette} aria-haspopup="dialog" data-attr="not-found-search-open">
      <Search aria-hidden />
      {label}
    </Button>
  )
}
