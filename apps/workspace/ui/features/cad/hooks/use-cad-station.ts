'use client'

import { useEffect, useMemo } from 'react'
import type { CadEvent } from '@/lib/cad/live-events'
import type { CadConnectionView } from '@/lib/cad/wire'
import { stationOf, type Station } from '../lib/station'
import { useCadClient } from './client-context'
import { useShownStore } from './shown-element'
import { useCadEvents } from './use-cad-events'
import { useCadHost, type CadHostState } from './use-cad-host'
import { useLiveResource, type LiveResource } from './use-live-resource'

const PRESENCE_POLL_MS = 30_000

export interface CadStation {
  host: CadHostState
  connection: LiveResource<CadConnectionView>
  station: Station | null
}

export function useCadConnection(): LiveResource<CadConnectionView> {
  const client = useCadClient()
  const connection = useLiveResource('me', (signal) => client.connection(signal))
  const { reload } = connection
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
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, PRESENCE_POLL_MS)
    return () => clearInterval(timer)
  }, [client.live, reload])
  return connection
}

export function useCadStation(): CadStation {
  const host = useCadHost()
  const connection = useCadConnection()
  const { data } = connection
  const station = useMemo(() => (data ? stationOf(data, host.status) : null), [data, host.status])
  const projectId = station?.kind === 'linked' ? station.projectId : null
  const projectKey = station?.kind === 'linked' ? station.model.projectKey : null

  useEffect(() => {
    useShownStore.setState({ focus: projectId && projectKey ? { projectId, projectKey } : null })
  }, [projectId, projectKey])

  return { host, connection, station }
}
