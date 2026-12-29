'use client'

import type { JSX, MouseEvent } from 'react'
import { useEffect, useEffectEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { UserRound } from 'lucide-react'

import { KEEPS_DRAWER_OPEN } from '@/components/ui/sidebar-drawer'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { YourTurnDot } from '@/components/ui/chat-state-mark'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { cn } from '@/lib/utils'
import { isPlainClick } from '@/shared/utils/plain-click'
import type { ProjectSwitcherProject } from './project-list'
import { useRailChats } from './rail-chats'
import { readLastProjectId } from './recent-projects'
import { PERSONAL_CHAT_PATH, type RailMode } from './rail-mode'
import { RailKeyHint } from './rail-key-hint'
import { moveTo, useRailSide } from './rail-side'
import { PROJECT_OVERVIEW_PATH } from './landing'
import { openOverviewFor } from './project-overview-entry'
import { PERSONAL_JUMP_KEY } from './shortcuts'
import type { PaletteSummon } from './shell-overlays'
import { RAIL_THUMB, RAIL_TRACK, RAIL_TRACK_TILE, RAIL_TRACK_TOP } from './rail-track'

export function projectModeHref(projectId: string | null): string {
  return projectId ? `/app/projects/${encodeURIComponent(projectId)}/chat` : PROJECT_OVERVIEW_PATH
}

export function RailModeSwitch({
  mode,
  projects,
  collapsed,
  inDrawer = false,
  navigate,
  tourAnchor,
}: {
  mode: RailMode
  projects: readonly ProjectSwitcherProject[]
  collapsed: boolean
  /** In the phone's drawer no pointer hovers before it taps, so the other side is warmed as the drawer opens. */
  inDrawer?: boolean
  navigate?: (href: string) => void
  tourAnchor: string
}): JSX.Element {
  const t = useTranslations(navCopy)
  const router = useRouter()
  const begin = useRailSide((s) => s.begin)
  const railChats = useRailChats()
  const other: RailMode = mode === 'personal' ? 'project' : 'personal'
  const readLast = (): string | null => readLastProjectId(projects.map((project) => project.id))

  const [lastId, setLastId] = useState<string | null>(null)
  useEffect(() => setLastId(readLastProjectId(projects.map((project) => project.id))), [projects, mode])
  const hrefs: Record<RailMode, string> = { personal: PERSONAL_CHAT_PATH, project: projectModeHref(lastId) }
  const labels: Record<RailMode, string> = { personal: t('railModePersonal'), project: t('railModeProject') }
  const callingThere = railChats?.callingOnOtherSide ?? 0
  const lastName = projects.find((project) => project.id === lastId)?.name

  const go = (next: RailMode, summon: PaletteSummon): void => {
    if (next === mode) return
    const projectId = next === 'personal' ? null : readLast()
    const href = next === 'personal' ? PERSONAL_CHAT_PATH : projectModeHref(projectId)
    if (openOverviewFor(href, summon)) return
    begin(moveTo({ mode: next, projectId }, href))
    ;(navigate ?? router.push)(href)
  }
  const warmOther = (): void => {
    railChats?.onWarmOtherSide?.()
    const projectId = readLast()
    if (other === 'personal') router.prefetch(PERSONAL_CHAT_PATH)
    else if (projectId) router.prefetch(projectModeHref(projectId))
  }
  const warmOnceShown = useEffectEvent(warmOther)
  useEffect(() => {
    if (inDrawer) warmOnceShown()
  }, [inDrawer])

  const linkTo = (value: RailMode) => ({
    href: hrefs[value],
    prefetch: false,
    'data-testid': `rail-mode-${value}`,
    'data-focus-inset': '',
    ...KEEPS_DRAWER_OPEN,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (!isPlainClick(event)) return
      event.preventDefault()
      go(value, event.detail === 0 ? 'keyboard' : 'pointer')
    },
  })
  const frame = {
    onPointerEnter: warmOther,
    onFocus: warmOther,
    'aria-label': t('railMode'),
    'data-testid': 'rail-mode-switch',
    'data-tour': tourAnchor,
    'data-shown': mode,
  }

  if (collapsed) {
    const personal = mode === 'personal'
    const label = personal ? (lastName ?? labels.project) : labels.personal
    return (
      <nav {...frame} data-rail-strip="" className={cn('bg-selected p-0.5', personal ? RAIL_TRACK : RAIL_TRACK_TOP)}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              {...linkTo(other)}
              aria-label={label}
              className={cn(
                'relative',
                RAIL_TRACK_TILE,
                personal ? RAIL_THUMB.personal : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <UserRound className="size-4" aria-hidden />
              {callingThere > 0 && (
                <>
                  <YourTurnDot onInk={personal} className="absolute right-0.5 top-0.5" />
                  <span className="sr-only">{t('chatsWaiting', { count: callingThere })}</span>
                </>
              )}
              {!personal && <RailKeyHint shortcutKey={PERSONAL_JUMP_KEY} />}
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      </nav>
    )
  }

  const half = (value: RailMode): JSX.Element => {
    const shown = value === mode
    const link = (
      <Link
        {...linkTo(value)}
        aria-current={shown ? 'true' : undefined}
        className={cn(
          'relative z-10 flex h-7 min-w-0 items-center justify-center rounded-inline px-2 text-[13px] transition-colors duration-quick ease-out hover:duration-0 motion-reduce:transition-none pointer-coarse:h-11',
          shown ? cn('font-medium', value === 'personal' ? 'text-primary-foreground' : 'text-foreground') : 'text-muted-foreground hover:text-foreground'
        )}
      >
        <span className="truncate">{labels[value]}</span>
        {!shown && callingThere > 0 && (
          <span className="relative w-0" data-testid="rail-mode-calling">
            <YourTurnDot className="absolute left-1.5 top-1/2 -translate-y-1/2" />
            <span className="sr-only">{t('chatsWaiting', { count: callingThere })}</span>
          </span>
        )}
        {value === 'personal' && !shown && <RailKeyHint shortcutKey={PERSONAL_JUMP_KEY} className="right-1 [&>kbd]:h-5 [&>kbd]:min-w-5" />}
      </Link>
    )
    const leadsTo = value === 'project' && !shown ? lastName : undefined
    return (
      <Tooltip key={value}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        {leadsTo && <TooltipContent side="bottom">{leadsTo}</TooltipContent>}
      </Tooltip>
    )
  }
  return (
    <nav {...frame} data-rail-wide="" className={cn('bg-selected relative grid w-full grid-cols-2 p-0.5', RAIL_TRACK)}>
      <span
        aria-hidden
        data-slot="rail-mode-thumb"
        className={cn(
          RAIL_THUMB[mode],
          'absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] transition-[translate,background-color,box-shadow] duration-quick ease-entrance motion-reduce:transition-none',
          mode === 'project' && 'translate-x-full'
        )}
      />
      {half('personal')}
      {half('project')}
    </nav>
  )
}
