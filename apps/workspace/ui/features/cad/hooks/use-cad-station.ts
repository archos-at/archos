'use client'

import { useEffect, useMemo, useState } from 'react'
import { useOnline } from '@/hooks/use-online'
import type { CadEvent } from '@/lib/cad/live-events'
import type { CadTelemetry } from '@/lib/cad/machine-telemetry'
import type { CadConnectionView } from '@/lib/cad/wire'
import { whoIsSignedIn } from '@/shared/session/who-is-signed-in'
import type { HostStatus } from '../lib/host'
import { stationOf, type Patience, type Station } from '../lib/station'
import { useCadClient } from './client-context'
import { useShownStore } from './shown-element'
import { useCadEvents } from './use-cad-events'
import { useOfferStore } from './cad-offer'
import { useCadHost, type CadHostState } from './use-cad-host'
import { useLiveResource, type LiveResource } from './use-live-resource'
import { usePaletteJourney } from './use-palette-journey'

const PRESENCE_POLL_MS = 30_000
const RECOVERY_POLL_MS = 4_000
/** A project just opened reaches the server within seconds; after this it is no longer waited for. */
export const FIRST_PATIENCE_MS = 12_000
export const LAST_PATIENCE_MS = 45_000
const OUTSIDE_ANY_OFFICE: CadTelemetry = 'on'

export interface CadStation {
  host: CadHostState
  connection: LiveResource<CadConnectionView>
  station: Station
  pick: (instanceId: string) => void
}

export function useCadConnection(): LiveResource<CadConnectionView> {
  const client = useCadClient()
  const connection = useLiveResource('me', (signal) => client.connection(signal))
  const { data, reload } = connection
  const isConnected = (data?.devices.length ?? 0) > 0
  useEffect(() => {
    if (isConnected) useOfferStore.setState({ ended: true })
  }, [isConnected])
  const pause = connection.problem ? RECOVERY_POLL_MS : PRESENCE_POLL_MS
  useCadEvents(
    (event: CadEvent) => {
      if (
        event.kind === 'cad.connection' ||
        event.kind === 'cad.selection' ||
        event.kind === 'cad.model'
      )
        void reload()
    },
    () => void reload()
  )
  useEffect(() => {
    if (!client.live) return
    const look = (): void => {
      if (document.visibilityState === 'visible') void reload()
    }
    const timer = setInterval(look, pause)
    window.addEventListener('online', look)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', look)
      document.removeEventListener('visibilitychange', look)
    }
  }, [client.live, pause, reload])
  return connection
}

/** A request refused for a missing sign-in looks like a lost line, so the server is asked who is signed in. */
function useSignedOut(failing: boolean): boolean {
  const [signedOut, setSignedOut] = useState(false)
  useEffect(() => {
    if (!failing) {
      setSignedOut(false)
      return
    }
    let left = false
    const ask = async (): Promise<void> => {
      const now = await whoIsSignedIn()
      if (!left) setSignedOut(now === 'nobody')
    }
    void ask()
    const timer = setInterval(() => void ask(), RECOVERY_POLL_MS)
    return () => {
      left = true
      clearInterval(timer)
    }
  }, [failing])
  return signedOut
}

function usePatience(waiting: boolean, about: string | null): Patience {
  const [patience, setPatience] = useState<Patience>('fresh')
  useEffect(() => {
    setPatience('fresh')
    if (!waiting) return
    const first = setTimeout(() => setPatience('waiting'), FIRST_PATIENCE_MS)
    const last = setTimeout(() => setPatience('over'), LAST_PATIENCE_MS)
    return () => {
      clearTimeout(first)
      clearTimeout(last)
    }
  }, [waiting, about])
  return waiting ? patience : 'fresh'
}

/** The bridge starts empty while the program opens; what it last said counts once it has spoken. */
const spoken = (host: CadHostState): HostStatus | null =>
  host.status ??
  (host.inside ? { state: 'starting', organizationName: null, openProject: null, reason: null, telemetry: null } : null)

export function useCadStation(office: string | null = null): CadStation {
  const host = useCadHost()
  const connection = useCadConnection()
  const online = useOnline()
  const { problem } = connection
  const data = host.looked ? connection.data : null
  const signedOut = useSignedOut(problem !== null && online)
  const [picked, pick] = useState<string | null>(null)

  const around = useMemo(
    () => ({ host: spoken(host), problem, online, signedOut, office, picked }),
    [host, problem, online, signedOut, office, picked]
  )
  const atFirst = useMemo(() => stationOf(data, { ...around, patience: 'fresh' }), [data, around])
  const patience = usePatience(
    atFirst.kind === 'loading' || atFirst.kind === 'connecting',
    host.status?.openProject ?? null
  )
  const station = useMemo(
    () => (patience === 'fresh' ? atFirst : stationOf(data, { ...around, patience })),
    [atFirst, data, around, patience]
  )

  const projectId = station.kind === 'linked' ? station.projectId : null
  const projectKey = station.kind === 'linked' ? station.model.projectKey : null
  useEffect(() => {
    useShownStore.setState({ focus: projectId && projectKey ? { projectId, projectKey } : null })
  }, [projectId, projectKey])

  usePaletteJourney(host, station, signedOut ? OUTSIDE_ANY_OFFICE : (data?.officeReports ?? null))
  return { host, connection, station, pick }
}
