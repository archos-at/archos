'use client'

import * as React from 'react'

import { useReducedMotion } from '@/hooks/use-reduced-motion'

/** `--motion-base` */
export const SIDEBAR_FOLD_MS = 240
const STRIP_REACHED_MS = 120
const EASE_ENTRANCE = 'cubic-bezier(0.16, 1, 0.3, 1)'

export type SidebarGlide = 'closing' | 'opening'

export interface SidebarFold {
  strip: boolean
  glide: SidebarGlide | null
}

/** `moved` is false until the person folds or unfolds here: what is remembered from last time stands at once. */
export function useSidebarFold(narrow: boolean, moved: boolean): SidebarFold {
  const still = useReducedMotion() || !moved
  const [fold, setFold] = React.useState<SidebarFold & { narrow: boolean }>({ narrow, strip: narrow, glide: null })
  if (fold.narrow !== narrow) {
    setFold({ narrow, strip: narrow && still, glide: still ? null : narrow ? 'closing' : 'opening' })
  }
  const { glide } = fold
  React.useEffect(() => {
    if (glide === null) return
    const strip = setTimeout(() => setFold((now) => ({ ...now, strip: now.narrow })), STRIP_REACHED_MS)
    const end = setTimeout(() => setFold((now) => ({ ...now, glide: null })), SIDEBAR_FOLD_MS)
    return () => {
      clearTimeout(strip)
      clearTimeout(end)
    }
  }, [glide])
  return { strip: narrow && fold.strip, glide }
}

export interface StandingBeside {
  main: HTMLElement
  mainLeft: number
  anchor: Element | null
  anchorLeft: number
}

function mainBeside(rail: HTMLElement | null): HTMLElement | null {
  for (let shell = rail?.parentElement ?? null; shell; shell = shell.parentElement) {
    const main = shell.querySelector<HTMLElement>(':scope > main')
    if (main) return main
  }
  return null
}

export function standingBeside(rail: HTMLElement | null): StandingBeside | null {
  const main = mainBeside(rail)
  if (!main || typeof main.animate !== 'function') return null
  const { left, top, width, height } = main.getBoundingClientRect()
  const seen = document.elementFromPoint(left + width / 2, top + height / 3)
  const anchor = seen && seen !== main && main.contains(seen) ? seen : null
  return { main, mainLeft: left, anchor, anchorLeft: anchor?.getBoundingClientRect().left ?? left }
}

/** The page takes its new width in one layout and glides over from where it stood, in step with the rail's edge. */
export function glideFrom(before: StandingBeside | null): void {
  if (!before) return
  const { main, mainLeft, anchor, anchorLeft } = before
  const edge = mainLeft - main.getBoundingClientRect().left
  const seen = anchor?.isConnected ? anchorLeft - anchor.getBoundingClientRect().left : edge
  const by = Math.sign(edge) * Math.min(Math.abs(edge), Math.max(0, Math.sign(edge) * seen))
  if (by === 0) return
  main.animate([{ translate: `${by}px 0` }, { translate: '0 0' }], { duration: SIDEBAR_FOLD_MS, easing: EASE_ENTRANCE })
}
