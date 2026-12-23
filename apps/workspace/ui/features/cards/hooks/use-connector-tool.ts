'use client'

import { useEffect, useState } from 'react'
import { readConnector } from '@/adapters/api/connector-chat-client'
import type { ConnectorToolView } from '@/lib/connectors/wire'
import { singleLine } from '@/lib/text/graphemes'
import type { ProposedConnectorCall } from '../lib/connector-call'

export type ConnectorToolRead =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'loaded'; connector: string; tool: ConnectorToolView | null }

/** The connector's name and the tool's own settings, read only while there is something to decide. */
export function useConnectorTool(call: ProposedConnectorCall | null, wanted: boolean): ConnectorToolRead {
  const [read, setRead] = useState<ConnectorToolRead>({ status: 'loading' })
  const connectorId = call?.connectorId
  const name = call?.tool
  useEffect(() => {
    if (!wanted) return
    if (!connectorId) return setRead({ status: 'failed' })
    let current = true
    setRead({ status: 'loading' })
    readConnector(connectorId).then(
      (connector) => {
        if (!current) return
        const tool = connector.tools.find((candidate) => candidate.name === name) ?? null
        setRead({ status: 'loaded', connector: singleLine(connector.name), tool })
      },
      () => {
        if (current) setRead({ status: 'failed' })
      }
    )
    return () => {
      current = false
    }
  }, [connectorId, name, wanted])
  return read
}
