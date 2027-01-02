'use client'

import { useMemo } from 'react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { A2uiCard } from '@/features/a2ui/A2uiCard'
import { ProposalTransportProvider, type ProposalTransport } from '@/features/cards/hooks/proposal-transport'
import type { ProposalResponse } from '@/lib/proposals/types'
import { PRODUCT_NAME } from '@/lib/brand'
import { tellAssistant } from '../host/call-tool'
import { Notice, type HostApp, type ViewProps } from '../host/host-app'
import { appProposalTransport, proposalsOfResult } from './app-transport'
import { cardOfProposal, renderProposalCard } from './proposal-cards'

export function settledContext(response: ProposalResponse): string {
  const { proposal } = response
  const by = proposal.decidedByName ? ` by ${proposal.decidedByName}` : ''
  return `${PRODUCT_NAME} proposal ${proposal.id} is ${proposal.status}${by}; it is no longer open; do not apply or dismiss it.`
}

export function reportingTransport(app: Pick<HostApp, 'callServerTool' | 'updateModelContext'>, initial: readonly ProposalResponse[]): ProposalTransport {
  const base = appProposalTransport(app, initial)
  const told = new Map<string, string>()
  const report = async (response: ProposalResponse): Promise<ProposalResponse> => {
    const { id, status } = response.proposal
    const words = settledContext(response)
    if (status === 'proposed' || told.get(id) === words) return response
    told.set(id, words)
    await tellAssistant(app, [...told.values()].join('\n'))
    return response
  }
  return {
    ...base,
    get: (id) => base.get(id).then(report),
    apply: (id, body) => base.apply(id, body).then(report),
    dismiss: (id) => base.dismiss(id).then(report),
  }
}

export function ProposalCardView({ result, app }: Pick<ViewProps, 'result'> & { app: Pick<HostApp, 'callServerTool' | 'updateModelContext'> }) {
  const t = useTranslations(chatCopy)
  const initial = useMemo(() => proposalsOfResult(result), [result])
  const transport = useMemo(() => reportingTransport(app, initial ?? []), [app, initial])
  if (!result) return <Notice testId="mcp-app-waiting">{t('cards.mcpApp.waiting')}</Notice>
  if (!initial) return <Unreadable />
  if (initial.length === 0) return <Notice testId="mcp-app-none">{t('cards.mcpApp.none')}</Notice>
  return (
    <ProposalTransportProvider value={transport}>
      <div className="flex flex-col gap-3">
        {initial.map((response) => (
          <Proposal key={response.proposal.id} response={response} />
        ))}
      </div>
    </ProposalTransportProvider>
  )
}

function Proposal({ response: { proposal } }: { response: ProposalResponse }) {
  const t = useTranslations(chatCopy)
  const drawn = cardOfProposal(proposal, {
    files: (count) => t('cards.mcpApp.fileTitle', { count }),
    memory: t('cards.mcpApp.memoryTitle'),
  })
  if (drawn.kind === 'not-drawn') return <Notice testId="mcp-app-decide-in-workspace">{t('cards.mcpApp.decideInAgent')}</Notice>
  if (drawn.kind === 'connector-call') return <Notice testId="mcp-app-connector-call">{t('cards.mcpApp.connectorCall')}</Notice>
  if (drawn.kind === 'archicad-change') return <Notice testId="mcp-app-archicad-change">{t('cards.mcpApp.archicadChange')}</Notice>
  if (drawn.kind === 'invalid') return <Unreadable />
  return <A2uiCard card={drawn.card} surfaceKey={`proposal-${proposal.id}`} render={renderProposalCard} />
}

function Unreadable() {
  const t = useTranslations(chatCopy)
  return <Notice testId="mcp-app-unreadable">{t('cards.mcpApp.unreadable')}</Notice>
}
