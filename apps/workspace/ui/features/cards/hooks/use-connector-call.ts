'use client'

import { useMemo, useState } from 'react'
import { changeToolSetting } from '@/adapters/api/connectors-client'
import {
  connectorArguments,
  connectorCallOf,
  type ConnectorArgument,
  type ProposedConnectorCall,
} from '../lib/connector-call'
import { useConnectorTool, type ConnectorToolRead } from './use-connector-tool'
import { useServerProposal, type ServerProposal } from './use-server-proposal'

export interface ConnectorCallDecision {
  /** Busy too while „always“ is being saved, which comes before the call runs. */
  server: ServerProposal<'operation'>
  call: ProposedConnectorCall | null
  summary: string
  entries: readonly ConnectorArgument[]
  read: ConnectorToolRead
  deciding: boolean
  unfolded: ReadonlySet<string>
  toggle: (key: string) => void
  /** Something is shortened that the person has not opened yet. */
  unread: boolean
  offersAlways: boolean
  always: 'idle' | 'working' | 'not-saved'
  allowAlways: () => Promise<void>
}

const toggled = (keys: ReadonlySet<string>, key: string): ReadonlySet<string> => {
  const next = new Set(keys)
  if (!next.delete(key)) next.add(key)
  return next
}

/** One call to a person's connector, from what it sends to the person's decision. */
export function useConnectorCall(
  proposalId: string,
  { summary: asked, input, onlyShown = false }: { summary: string; input?: Record<string, unknown>; onlyShown?: boolean }
): ConnectorCallDecision {
  const server = useServerProposal(proposalId, 'operation')
  const { proposal } = server
  const shownInput = proposal?.payload.input ?? input
  const call = useMemo(() => (shownInput ? connectorCallOf(shownInput) : null), [shownInput])
  const entries = useMemo(() => connectorArguments(call?.arguments ?? shownInput ?? {}), [call, shownInput])
  const deciding = proposal?.status === 'proposed' && proposal.canDecide
  const read = useConnectorTool(call, deciding && !onlyShown)

  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set())
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set())
  const [always, setAlways] = useState<ConnectorCallDecision['always']>('idle')
  const unread = entries.some((entry) => entry.preview !== null && !seen.has(entry.key))

  const allowAlways = async (): Promise<void> => {
    if (!call || unread || always === 'working' || server.busy) return
    setAlways('working')
    try {
      await changeToolSetting(call.connectorId, { tools: [call.tool], setting: 'allow' })
    } catch {
      setAlways('not-saved')
      return
    }
    await server.decide('apply')
    setAlways('idle')
  }

  return {
    server:
      always === 'working'
        ? { ...server, busy: { action: 'apply', withBody: true }, decide: async () => undefined }
        : server,
    call,
    summary: proposal?.payload.summary ?? asked,
    entries,
    read,
    deciding,
    unfolded,
    toggle: (key) => {
      setUnfolded((keys) => toggled(keys, key))
      setSeen((keys) => new Set(keys).add(key))
    },
    unread,
    offersAlways: read.status === 'loaded' && read.tool?.setting === 'approval',
    always,
    allowAlways,
  }
}
