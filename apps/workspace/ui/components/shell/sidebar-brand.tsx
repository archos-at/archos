'use client'

import Link from 'next/link'
import { PanelLeft } from 'lucide-react'

import { Logo } from '@/components/brand/logo'
import { useSidebar } from '@/components/ui/sidebar'
import { KEEPS_DRAWER_OPEN } from '@/components/ui/sidebar-drawer'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { TOUR_ANCHORS } from '@/lib/onboarding/product-tour'
import { cn } from '@/lib/utils'
import { BRAND_INSET_RAIL, BRAND_ROW } from './brand-slot'
import { PROJECT_OVERVIEW_PATH } from './landing'
import { overviewLinkClick } from './project-overview-entry'
import { ShellSearchButton } from './shell-search-button'

export function SidebarBrand({ iconRail }: { iconRail: boolean }) {
  const t = useTranslations(navCopy)
  const { isMobile } = useSidebar()

  const home = (
    <Link
      href={PROJECT_OVERVIEW_PATH}
      onClick={(event) => overviewLinkClick(PROJECT_OVERVIEW_PATH, event)}
      aria-label={t('allProjects')}
      data-tour={TOUR_ANCHORS.projects}
      data-focus-inset=""
      data-rail-wide=""
      {...KEEPS_DRAWER_OPEN}
      className="text-foreground rounded-control pointer-coarse:py-2.5"
    >
      <Logo size="small" />
    </Link>
  )

  return (
    <div className={cn(BRAND_ROW, iconRail ? 'justify-center' : BRAND_INSET_RAIL)}>
      {!iconRail && home}
      <div data-rail-wide={iconRail ? undefined : ''} className={cn('flex items-center gap-0.5', !iconRail && 'ml-auto')}>
        {!iconRail && <ShellSearchButton className="hover:bg-selected size-7 [&_svg]:size-4" />}
        {!isMobile && <RailFoldButton />}
      </div>
    </div>
  )
}

export function RailFoldButton({ className }: { className?: string }) {
  const t = useTranslations(navCopy)
  const { state, peek, strip, toggleSidebar } = useSidebar()
  const folded = state === 'collapsed'
  return (
    <button
      type="button"
      data-slot="rail-fold"
      data-rail-strip={strip ? '' : undefined}
      data-focus-inset=""
      onClick={toggleSidebar}
      aria-label={folded ? (peek ? t('pinSidebar') : t('expandSidebar')) : t('collapseSidebar')}
      aria-expanded={!folded}
      className={cn(
        'text-muted-foreground hover:bg-selected hover:text-foreground active:bg-pressed flex shrink-0 items-center justify-center rounded-control transition-colors duration-quick ease-out hover:duration-0 motion-reduce:transition-none pointer-coarse:size-11',
        strip ? 'size-8' : 'size-7',
        className
      )}
    >
      <PanelLeft className="size-4" aria-hidden />
    </button>
  )
}
