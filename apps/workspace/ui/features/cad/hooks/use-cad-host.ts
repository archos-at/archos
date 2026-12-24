'use client'

import { useEffect, useState } from 'react'
import { readHostStatus, type HostStatus } from '../lib/host'

const POLL_MS = 1_500

export interface CadHostState {
  /** False until the page has looked for the program around it. */
  looked: boolean
  inside: boolean
  status: HostStatus | null
}

const OUTSIDE: CadHostState = { looked: false, inside: false, status: null }

const same = (a: CadHostState, b: CadHostState): boolean =>
  a.looked === b.looked &&
  a.inside === b.inside &&
  a.status?.state === b.status?.state &&
  a.status?.organizationName === b.status?.organizationName &&
  a.status?.openProject === b.status?.openProject &&
  a.status?.reason === b.status?.reason &&
  a.status?.telemetry === b.status?.telemetry

/** The add-on may hand over its bridge after the page has loaded, and never says when its state changed. */
export function useCadHost(): CadHostState {
  const [state, setState] = useState<CadHostState>(OUTSIDE)

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const look = async (): Promise<void> => {
      const host = window.CadHost
      const status =
        host && document.visibilityState === 'visible'
          ? readHostStatus(await host.getStatus().catch(() => null))
          : null
      if (stopped) return
      setState((now) => {
        const next = { looked: true, inside: host !== undefined, status: status ?? (host ? now.status : null) }
        return same(now, next) ? now : next
      })
      timer = setTimeout(() => void look(), POLL_MS)
    }
    void look()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
    }
  }, [])

  return state
}
