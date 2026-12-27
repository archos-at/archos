'use client'

import { useEffect, useState } from 'react'

import type { RailSide } from './rail-side'
import { sideOffRoute, sideOfPath } from './shell-side'

/** The side the page stands on, and on a page of the office or the person the side they came from. */
export function useStandingSide(pathname: string, lastSide: RailSide | undefined, projectIds: readonly string[]): { side: RailSide; onSide: boolean } {
  const routeSide = sideOfPath(pathname)
  const [remembered, setRemembered] = useState<RailSide | null>(null)
  const routeMode = routeSide?.mode
  const routeProjectId = routeSide?.projectId ?? null
  useEffect(() => {
    if (routeMode) setRemembered({ mode: routeMode, projectId: routeProjectId })
  }, [routeMode, routeProjectId])
  return { side: routeSide ?? sideOffRoute(remembered, lastSide, projectIds), onSide: routeSide !== null }
}
