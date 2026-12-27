'use client'

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'

import { useShortcutsPreference } from '@/hooks/use-shortcuts-preference'
import { CommandPalette } from './command-palette'
import { useInsideProgram } from './inside-program'
import { projectIdFromPathname } from './org-sections'
import { moveTo, shownSide, useRailSide } from './rail-side'
import { sideOfPath } from './shell-side'
import { useShellOverlays } from './shell-overlays'
import { ShortcutsCheatsheet } from './shortcuts-cheatsheet'
import {
  isModifierKey,
  JUMP_HINTS_AFTER_MS,
  jumpTargets,
  LEADER_KEY,
  LEADER_TIMEOUT_MS,
  resolveJump,
  type ShortcutFlags,
} from './shortcuts'
import { typing } from '@/components/ui/typing-target'
import { openOverviewFor } from './project-overview-entry'

export interface KeyboardShortcutsProps {
  authRequired: boolean
  showKnowledge?: boolean
  showAutomation?: boolean
  canAccessOfficeShelf?: boolean
  canAccessOfficeStandards?: boolean
  canCollaborate?: boolean
  canAccessInbox?: boolean
  inboundMail?: boolean
  showConnectors?: boolean
}

export function KeyboardShortcuts({
  authRequired,
  showKnowledge = false,
  showAutomation = false,
  canAccessOfficeShelf = false,
  canAccessOfficeStandards = false,
  canCollaborate = false,
  canAccessInbox = false,
  inboundMail = false,
  showConnectors = false,
}: KeyboardShortcutsProps) {
  const { enabled } = useShortcutsPreference()
  const insideProgram = useInsideProgram()
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const paletteOpen = useShellOverlays((s) => s.paletteOpen)
  const setPaletteOpen = useShellOverlays((s) => s.setPaletteOpen)
  const paletteSummon = useShellOverlays((s) => s.paletteSummon)
  const togglePalette = useShellOverlays((s) => s.togglePalette)
  const [cheatsheetOpen, setCheatsheetOpen] = React.useState(false)
  const leaderArmedAtRef = React.useRef<number | null>(null)

  const flags: ShortcutFlags = React.useMemo(
    () => ({
      showKnowledge,
      showAutomation,
      canAccessOfficeShelf,
      canAccessOfficeStandards,
      canCollaborate,
      canAccessInbox: canAccessInbox && !insideProgram,
      inboundMail: inboundMail && !insideProgram,
      insideProgram,
    }),
    [
      showKnowledge,
      showAutomation,
      canAccessOfficeShelf,
      canAccessOfficeStandards,
      canCollaborate,
      canAccessInbox,
      inboundMail,
      insideProgram,
    ],
  )

  const destinations = React.useMemo(() => jumpTargets(flags), [flags])

  const setJumpHints = useShellOverlays((s) => s.setJumpHints)
  const standingSide = React.useEffectEvent(() => {
    const { pending, standing } = useRailSide.getState()
    return standing ? shownSide(pending, standing) : sideOfPath(pathname)
  })
  const jump = React.useEffectEvent((href: string): void => {
    if (openOverviewFor(href, 'keyboard')) return
    const { standing, begin } = useRailSide.getState()
    const move = standing && moveTo(sideOfPath(href) ?? standing, href)
    if (move && move.path !== pathname) begin(move)
    router.push(href)
  })

  React.useEffect(() => {
    if (!enabled) return

    let hints: ReturnType<typeof setTimeout> | undefined
    const disarm = (): void => {
      leaderArmedAtRef.current = null
      clearTimeout(hints)
      setJumpHints(false)
    }
    const arm = (): void => {
      leaderArmedAtRef.current = Date.now()
      hints = setTimeout(() => {
        setJumpHints(true)
        hints = setTimeout(disarm, LEADER_TIMEOUT_MS - JUMP_HINTS_AFTER_MS)
      }, JUMP_HINTS_AFTER_MS)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return

      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault()
        disarm()
        setCheatsheetOpen(false)
        togglePalette()
        return
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (typing(event.target)) return

      if (event.key === '?') {
        event.preventDefault()
        disarm()
        setCheatsheetOpen(true)
        return
      }

      const armedAt = leaderArmedAtRef.current
      if (armedAt !== null && Date.now() - armedAt <= LEADER_TIMEOUT_MS) {
        if (isModifierKey(event.key)) return
        disarm()
        const href = resolveJump(event.key, flags, standingSide())
        if (href) {
          event.preventDefault()
          jump(href)
        }
        return
      }

      if (event.key.toLowerCase() === LEADER_KEY && !event.shiftKey) {
        arm()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('blur', disarm)
    window.addEventListener('pointerdown', disarm)
    return () => {
      disarm()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', disarm)
      window.removeEventListener('pointerdown', disarm)
    }
  }, [enabled, flags, togglePalette, setJumpHints])

  return (
    <>
      {/* Mounted whether or not shortcuts are on: turning the keys off must
          not take the search button's palette with them. */}
      <CommandPalette open={paletteOpen} instant={paletteSummon === 'keyboard'} onOpenChange={setPaletteOpen} authRequired={authRequired} showConnectors={showConnectors} destinations={destinations} projectId={projectIdFromPathname(pathname)} />
      {/* Only `?` opens the cheatsheet, so it only ever opens for someone at a
          keyboard; with shortcuts off it is not mounted at all. */}
      {enabled && (
      <ShortcutsCheatsheet open={cheatsheetOpen} onOpenChange={setCheatsheetOpen} {...flags} />
      )}
    </>
  )
}
