'use client'

import { useEffect, useState } from 'react'
import type { CadSystem } from '@/lib/cad/setup-wire'

export type ThisComputer = CadSystem | 'handheld' | 'other'

/** A computer the CAD program runs on. */
export const isDesk = (computer: ThisComputer | null): computer is CadSystem => computer === 'windows' || computer === 'macos'

/** An iPad calls itself a Mac; only its touch points give it away. */
export function computerOf(platform: string, touchPoints: number): ThisComputer {
  if (/^win/i.test(platform)) return 'windows'
  if (/^mac/i.test(platform) && touchPoints < 2) return 'macos'
  return touchPoints > 1 ? 'handheld' : 'other'
}

export function useThisComputer(): ThisComputer | null {
  const [computer, setComputer] = useState<ThisComputer | null>(null)
  useEffect(() => {
    const { navigator } = window
    const named = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    setComputer(computerOf(named || navigator.platform, navigator.maxTouchPoints ?? 0))
  }, [])
  return computer
}
