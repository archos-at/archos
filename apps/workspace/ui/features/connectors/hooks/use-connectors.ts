'use client'

import { useCallback, useEffect, useState } from 'react'
import { listConnectors } from '@/adapters/api/connectors-client'
import type { ConnectorList, ConnectorView } from '@/lib/connectors/wire'

export interface Connectors {
  list: ConnectorList | null
  failed: boolean
  load: () => Promise<void>
  put: (connector: ConnectorView) => void
  change: (id: string, change: (connector: ConnectorView) => ConnectorView) => void
  drop: (id: string) => void
}

export function useConnectors(): Connectors {
  const [list, setList] = useState<ConnectorList | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    try {
      setList(await listConnectors())
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const edit = useCallback((next: (connectors: ConnectorView[]) => ConnectorView[]): void => {
    setList((current) => current && { ...current, connectors: next(current.connectors) })
  }, [])

  const put = useCallback(
    (connector: ConnectorView): void =>
      edit((connectors) =>
        connectors.some((one) => one.id === connector.id)
          ? connectors.map((one) => (one.id === connector.id ? connector : one))
          : [...connectors, connector],
      ),
    [edit],
  )
  const change = useCallback(
    (id: string, apply: (connector: ConnectorView) => ConnectorView): void =>
      edit((connectors) => connectors.map((one) => (one.id === id ? apply(one) : one))),
    [edit],
  )
  const drop = useCallback((id: string): void => edit((connectors) => connectors.filter((one) => one.id !== id)), [edit])

  return { list, failed, load, put, change, drop }
}
