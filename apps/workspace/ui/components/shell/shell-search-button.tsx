'use client'

import type { JSX } from 'react'
import { Search } from 'lucide-react'
import { usePathname } from 'next/navigation'

import { FOCUS_RING } from '@/components/ui/focus-ring'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TOUR_ANCHORS } from '@/lib/onboarding/product-tour'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { cn } from '@/lib/utils'
import { useShellOverlays } from './shell-overlays'
import { useModifierLabel } from './shortcut-keys'

const SEARCH_PAGE = '/app/search'

export function ShellSearchButton({ className }: { className?: string }): JSX.Element {
  const t = useTranslations(navCopy)
  const mod = useModifierLabel()
  const open = useShellOverlays((s) => s.paletteOpen)
  const openPalette = useShellOverlays((s) => s.openPaletteByPointer)
  const here = (usePathname() ?? '').startsWith(SEARCH_PAGE)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
    <button
      type="button"
      onClick={openPalette}
      aria-label={t('search.open')}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-keyshortcuts="Control+K Meta+K"
      data-testid="shell-search"
      data-tour={TOUR_ANCHORS.search}
      data-here={here ? '' : undefined}
      className={cn(
        'text-muted-foreground hover:bg-hover hover:text-foreground active:bg-pressed duration-quick pointer-coarse:size-11 relative flex size-9 shrink-0 items-center justify-center rounded-control transition-colors ease-out motion-reduce:transition-none',
        FOCUS_RING,
        here && 'bg-sheet text-foreground shadow-xs',
        className
      )}
    >
      <Search className="size-[1.125rem]" aria-hidden />
    </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" tone="paper">
        <span className="flex items-baseline gap-2">
          {t('search.open')}
          <span className="text-muted-foreground font-normal">{mod} K</span>
        </span>
      </TooltipContent>
    </Tooltip>
  )
}
