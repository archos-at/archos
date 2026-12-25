'use client'

import type { JSX, MouseEvent } from 'react'
import { useEffect, useEffectEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { LockKeyhole, Users } from 'lucide-react'

import { FOCUS_RING } from '@/components/ui/focus-ring'
import { KEEPS_DRAWER_OPEN } from '@/components/ui/sidebar-drawer'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { cn } from '@/lib/utils'
import { useRailChats } from './rail-chats'
import { readLastProjectId } from './recent-projects'
import { PERSONAL_CHAT_PATH, type RailMode } from './rail-mode'
import { useRailSide } from './rail-side'

export function projectModeHref(projectId: string | null): string {
  return projectId ? `/app/projects/${encodeURIComponent(projectId)}/chat` : '/app/projects'
}

const ICON = { personal: LockKeyhole, project: Users } as const

function opensElsewhere(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0
}

const THUMB = {
  personal: 'bg-primary',
  project: 'bg-sheet shadow-xs',
} as const

export function RailModeSwitch({
  mode,
  projectIds,
  collapsed,
  inDrawer = false,
  navigate,
  tourAnchor,
}: {
  mode: RailMode
  projectIds: readonly string[]
  collapsed: boolean
  /** In the phone's drawer no pointer hovers before it taps, so the other side is warmed as the drawer opens. */
  inDrawer?: boolean
  navigate?: (href: string) => void
  tourAnchor: string
}): JSX.Element {
  const t = useTranslations(navCopy)
  const router = useRouter()
  const pending = useRailSide((s) => s.pending)
  const begin = useRailSide((s) => s.begin)
  const railChats = useRailChats()
  const shown = pending?.mode ?? mode
  const other: RailMode = shown === 'personal' ? 'project' : 'personal'
  const sideHref = (side: RailMode): string => (side === 'personal' ? PERSONAL_CHAT_PATH : projectModeHref(readLastProjectId(projectIds)))

  const [projectHref, setProjectHref] = useState(() => projectModeHref(null))
  useEffect(() => setProjectHref(projectModeHref(readLastProjectId(projectIds))), [projectIds, mode])

  const go = (next: RailMode): void => {
    if (next === shown) return
    const projectId = next === 'personal' ? null : readLastProjectId(projectIds)
    if (next === 'personal' || projectId) begin({ mode: next, projectId })
    ;(navigate ?? router.push)(sideHref(next))
  }
  const warmOther = (): void => {
    railChats?.onWarmOtherSide?.()
    router.prefetch(sideHref(other))
  }
  const warmOnceShown = useEffectEvent(warmOther)
  useEffect(() => {
    if (inDrawer) warmOnceShown()
  }, [inDrawer])
  const item = (value: RailMode, label: string): JSX.Element => {
    const Icon = ICON[value]
    return (
      <Link
        href={value === 'personal' ? PERSONAL_CHAT_PATH : projectHref}
        prefetch={false}
        aria-label={label}
        aria-current={value === shown ? 'true' : undefined}
        onClick={(event) => {
          if (opensElsewhere(event)) return
          event.preventDefault()
          go(value)
        }}
        title={collapsed ? label : undefined}
        data-testid={`rail-mode-${value}`}
        {...KEEPS_DRAWER_OPEN}
        className={cn(
'text-muted-foreground hover:text-foreground relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-[4px] px-2 text-[13px] pointer-coarse:h-11',
          'transition-colors duration-quick ease-out motion-reduce:transition-none',
          value === shown && 'font-medium',
          value === shown && (value === 'personal' ? 'text-primary-foreground hover:text-primary-foreground' : 'text-foreground'),
          FOCUS_RING,
          collapsed && 'size-8 px-0'
        )}
      >
        <Icon className="size-3.5" aria-hidden />
        {!collapsed && label}
      </Link>
    )
  }
  return (
    <nav
      onPointerEnter={warmOther}
      onFocus={warmOther}
      aria-label={t('railMode')}
      data-testid="rail-mode-switch"
      data-tour={tourAnchor}
      data-shown={shown}
      className={cn('bg-selected relative gap-0 rounded-[6px] p-0.5', collapsed ? 'flex flex-col' : 'grid w-full grid-cols-2')}
    >
      <span
        aria-hidden
        data-slot="rail-mode-thumb"
        className={cn(
          'absolute rounded-[4px] transition-[translate,background-color,box-shadow] duration-quick ease-entrance motion-reduce:transition-none',
          collapsed ? 'inset-x-0.5 top-0.5 h-[calc(50%-2px)]' : 'inset-y-0.5 left-0.5 w-[calc(50%-2px)]',
          shown === 'project' && (collapsed ? 'translate-y-full' : 'translate-x-full'),
          THUMB[shown]
        )}
      />
      {item('personal', t('railModePersonal'))}
      {item('project', t('railModeProject'))}
    </nav>
  )
}
