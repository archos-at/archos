'use client'

import { useEffect, useState } from 'react'
import type { CadSystem } from '@/lib/cad/setup-wire'

export type ThisComputer = CadSystem | 'handheld' | 'other'

/** A computer the CAD program runs on. */
export const isDesk = (computer: ThisComputer | null): computer is CadSystem => computer === 'windows' || computer === 'macos'

const SMALLEST_DESK_SCREEN = 600

/** An iPad calls itself a Mac, and a phone may ask for the page of a computer: touch points and the screen give them away. */
export function computerOf(platform: string, touchPoints: number, screenSide = Infinity): ThisComputer {
  if (screenSide < SMALLEST_DESK_SCREEN) return 'handheld'
  if (/^win/i.test(platform)) return 'windows'
  if (/^mac/i.test(platform) && touchPoints < 2) return 'macos'
  return touchPoints > 1 ? 'handheld' : 'other'
}

export function useThisComputer(): ThisComputer | null {
  const [computer, setComputer] = useState<ThisComputer | null>(null)
  useEffect(() => {
    const { navigator, screen } = window
    const named = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    setComputer(computerOf(named || navigator.platform, navigator.maxTouchPoints ?? 0, Math.min(screen.width, screen.height) || Infinity))
  }, [])
  return computer
}
