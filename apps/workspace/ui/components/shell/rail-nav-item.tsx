'use client'

import type { JSX, MouseEvent, ReactNode, Ref } from 'react'
import Link from 'next/link'

import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'
import type { ProjectSection } from './project-sections'
import { RailActivePill } from './rail-active-pill'
import { RailKeyHint } from './rail-key-hint'
import { ShortcutKeys } from './shortcut-keys'
import { useShellOverlays } from './shell-overlays'
import { LEADER_KEY } from './shortcuts'

const TILE_CORNER =
  'group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:-top-0.5 group-data-[collapsible=icon]:-right-1 group-data-[collapsible=icon]:ml-0 group-data-[collapsible=icon]:[&_[data-slot=count-pill]]:ring-sidebar group-data-[collapsible=icon]:[&_[data-slot=count-pill]]:h-4 group-data-[collapsible=icon]:[&_[data-slot=count-pill]]:min-w-4 group-data-[collapsible=icon]:[&_[data-slot=count-pill]]:px-1 group-data-[collapsible=icon]:[&_[data-slot=count-pill]]:text-[10px] group-data-[collapsible=icon]:[&_[data-slot=count-pill]]:ring-2'

export interface RailNavItemProps {
  icon: ProjectSection['icon']
  href: string
  active: boolean
  label: string
  /** Starts something rather than goes somewhere, so it stands in ink among the places. */
  starts?: boolean
  badge?: ReactNode
  tooltip: boolean
  shortcutKey?: string
  pillId: string
  tourAnchor: string
  onNavigate?: () => void
  /** Set when a press opens something beside the row instead of leaving the page. */
  opens?: { open: boolean; onClick: (event: MouseEvent<HTMLAnchorElement>) => void; ref: Ref<HTMLLIElement> }
}

export function RailNavItem({
  icon: Icon,
  href,
  active,
  label,
  starts = false,
  badge,
  tooltip,
  shortcutKey,
  pillId,
  tourAnchor,
  onNavigate,
  opens,
}: RailNavItemProps): JSX.Element {
  const hinting = useShellOverlays((state) => state.jumpHints) && Boolean(shortcutKey)
  return (
    <SidebarMenuItem ref={opens?.ref}>
      <SidebarMenuButton
        asChild
        isActive={active}
        tooltip={tooltip || shortcutKey ? { children: <RailTooltip label={tooltip ? label : null} shortcutKey={shortcutKey} /> } : undefined}
        tooltipWhenExpanded={!tooltip && Boolean(shortcutKey)}
        className={cn(
          'h-8 gap-[11px] rounded-control px-3 text-[13px] font-normal hover:text-foreground hover:duration-0 pointer-coarse:h-11',
          'group-data-[collapsible=icon]:overflow-visible group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0! pointer-coarse:group-data-[collapsible=icon]:size-11!',
          active || starts ? 'text-foreground' : 'text-muted-foreground',
          active
            ? 'data-[active=true]:text-foreground hover:bg-transparent active:bg-transparent data-[active=true]:bg-transparent font-medium data-[active=true]:font-medium'
            : 'hover:bg-selected active:bg-pressed data-[state=open]:bg-selected'
        )}
      >
        <Link
          href={href}
          aria-current={active ? 'page' : undefined}
          aria-expanded={opens && !active ? opens.open : undefined}
          data-state={opens ? (opens.open ? 'open' : 'closed') : undefined}
          data-tour={tourAnchor}
          data-attr={`rail-${tourAnchor}-open`}
          onClick={opens?.onClick}
          onNavigate={onNavigate}
        >
          {active && <RailActivePill pillId={pillId} at={href} />}
          <Icon aria-hidden className="relative size-4 shrink-0" />
          {/* `data-slot`, because the label is no longer the only <span> inside
              this anchor — the active pill is one too. A test (or a stylesheet)
              reaching for "the rail entry's text" should say so rather than
              picking the first span and hoping. */}
          <span data-slot="rail-nav-label" data-rail-wide="" className={cn('truncate', tooltip ? 'sr-only' : 'relative')}>
            {label}
          </span>
          {badge && (
            <span data-rail-wide="" className={cn('relative ml-auto empty:hidden', TILE_CORNER, hinting && 'invisible')}>
              {badge}
            </span>
          )}
          {shortcutKey && <RailKeyHint shortcutKey={shortcutKey} />}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function RailTooltip({ label, shortcutKey }: { label: string | null; shortcutKey?: string }): JSX.Element {
  return (
    <span className="flex items-center gap-2">
      {label}
      {shortcutKey && (
        <ShortcutKeys
          segments={[
            { kind: 'chord', caps: [LEADER_KEY.toUpperCase()] },
            { kind: 'then' },
            { kind: 'chord', caps: [shortcutKey.toUpperCase()] },
          ]}
        />
      )}
    </span>
  )
}
