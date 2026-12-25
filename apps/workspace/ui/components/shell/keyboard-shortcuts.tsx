'use client'

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'

import { useShortcutsPreference } from '@/hooks/use-shortcuts-preference'
import { CommandPalette } from './command-palette'
import { projectIdFromPathname } from './org-sections'
import { useShellOverlays } from './shell-overlays'
import { ShortcutsCheatsheet } from './shortcuts-cheatsheet'
import {
  isModifierKey,
  jumpTargets,
  LEADER_KEY,
  LEADER_TIMEOUT_MS,
  resolveJump,
  type ShortcutFlags,
} from './shortcuts'
import { openOverviewFor } from './project-overview-entry'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export interface KeyboardShortcutsProps {
  authRequired: boolean
  canViewOrganization: boolean
  showKnowledge?: boolean
  showModels?: boolean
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
  canViewOrganization,
  showKnowledge = false,
  showModels = false,
  showAutomation = false,
  canAccessOfficeShelf = false,
  canAccessOfficeStandards = false,
  canCollaborate = false,
  canAccessInbox = false,
  inboundMail = false,
  showConnectors = false,
}: KeyboardShortcutsProps) {
  const { enabled } = useShortcutsPreference()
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
      canViewOrganization,
      showKnowledge,
      showAutomation,
      showModels,
      canAccessOfficeShelf,
      canAccessOfficeStandards,
      canCollaborate,
      canAccessInbox,
      inboundMail,
    }),
    [
      canViewOrganization,
      showKnowledge,
      showAutomation,
      showModels,
      canAccessOfficeShelf,
      canAccessOfficeStandards,
      canCollaborate,
      canAccessInbox,
      inboundMail,
    ],
  )

  const destinations = React.useMemo(() => jumpTargets(flags), [flags])

  const projectIdRef = React.useRef<string | null>(null)
  projectIdRef.current = projectIdFromPathname(pathname)

  React.useEffect(() => {
    if (!enabled) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return

      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault()
        leaderArmedAtRef.current = null
        setCheatsheetOpen(false)
        togglePalette()
        return
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isEditableTarget(event.target)) return

      if (event.key === '?') {
        event.preventDefault()
        leaderArmedAtRef.current = null
        setCheatsheetOpen(true)
        return
      }

      const armedAt = leaderArmedAtRef.current
      if (armedAt !== null && Date.now() - armedAt <= LEADER_TIMEOUT_MS) {
        if (isModifierKey(event.key)) return
        leaderArmedAtRef.current = null
        const href = resolveJump(event.key, flags, projectIdRef.current)
        if (href) {
          event.preventDefault()
          if (!openOverviewFor(href, 'keyboard')) router.push(href)
        }
        return
      }

      if (event.key.toLowerCase() === LEADER_KEY && !event.shiftKey) {
        leaderArmedAtRef.current = Date.now()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, router, flags, togglePalette])

  return (
    <>
      {/* Mounted whether or not shortcuts are on: turning the keys off must
          not take the search button's palette with them. */}
      <CommandPalette open={paletteOpen} instant={paletteSummon === 'keyboard'} onOpenChange={setPaletteOpen} authRequired={authRequired} canViewOrganization={canViewOrganization} showConnectors={showConnectors} destinations={destinations} projectId={projectIdFromPathname(pathname)} />
      {/* Only `?` opens the cheatsheet, so it only ever opens for someone at a
          keyboard; with shortcuts off it is not mounted at all. */}
      {enabled && (
      <ShortcutsCheatsheet
        open={cheatsheetOpen}
        onOpenChange={setCheatsheetOpen}
        canViewOrganization={canViewOrganization}
        showKnowledge={showKnowledge}
        showModels={showModels}
        showAutomation={showAutomation}
        canAccessOfficeShelf={canAccessOfficeShelf}
        canAccessOfficeStandards={canAccessOfficeStandards}
        canCollaborate={canCollaborate}
        canAccessInbox={canAccessInbox}
        inboundMail={inboundMail}
      />
      )}
    </>
  )
}
