'use client'

import type { JSX, ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { connectorIconPath } from '@/lib/connectors/icon-path'
import { formatAbsoluteTime } from '@/lib/format'
import { useDecidedProposals } from '../decided-proposals'
import { useConnectorCall } from '../hooks/use-connector-call'
import type { ProposalOfKind } from '../hooks/use-server-proposal'
import { endingOf } from '../lib/connector-call'
import { ConnectorCallAnswers, ConnectorCallFailure, ConnectorCallRequest } from './ConnectorCallParts'

interface ConnectorCallLineProps {
  proposalId: string
  summary: string
  /** Whose yes it waits for, unless it is the reader's. */
  waitsFor?: { name: string | null }
}

/** One call in the thread, between the work before it and the work after it. */
export function ConnectorCallLine({ proposalId, summary: asked, waitsFor }: ConnectorCallLineProps): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const call = useConnectorCall(proposalId, { summary: asked, onlyShown: true })
  const here = useDecidedProposals((state) => state.byId[proposalId])
  const proposal = here?.kind === 'operation' ? here : call.server.proposal
  const runs = useDecidedProposals((state) => state.runningId === proposalId)
  const icon = <ConnectorIcon name={call.summary} src={call.call && connectorIconPath(call.call.connectorId)} size={20} />

  if (!proposal || proposal.status === 'proposed') {
    const waits = runs ? t('approval.runs') : waitingWords(waitsFor, t)
    return (
      <Line status="proposed">
        <Said icon={icon} summary={call.summary} state={proposal || call.server.problem === null ? waits : null} />
      </Line>
    )
  }

  const ending = endingOf(proposal.status)
  return (
    <Collapsible asChild>
      <Line status={proposal.status}>
        <CollapsibleTrigger
          data-attr="connector-call-line-toggle"
          className="group/call hover:text-foreground focus-visible:ring-ring/50 touch-target -mx-1 flex max-w-full items-start gap-2 rounded-md px-1 text-left outline-none! focus-visible:ring-2"
        >
          <Said icon={icon} summary={proposal.payload.summary} state={t(`approval.${ending}`)} />
          <ChevronRight
            aria-hidden
            className="text-muted-foreground duration-quick mt-0.5 size-4 shrink-0 transition-transform ease-out group-data-[state=open]/call:rotate-90 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
        <div className="pl-7">
          <ConnectorCallFailure results={proposal.results} />
          <CollapsibleContent className="flex flex-col gap-2 pt-2 pb-1">
            <ConnectorCallRequest call={call} />
            <ConnectorCallAnswers results={proposal.results} />
            <DecidedBy proposal={proposal} />
          </CollapsibleContent>
        </div>
      </Line>
    </Collapsible>
  )
}

function waitingWords(waitsFor: ConnectorCallLineProps['waitsFor'], t: Translator): string {
  if (!waitsFor) return t('approval.waitsForYou')
  return waitsFor.name ? t('approval.waitsFor', { name: waitsFor.name }) : t('approval.waitsForSomeone')
}

function Line({ status, children, ...props }: { status: string; children: ReactNode }): JSX.Element {
  return (
    <div {...props} className="w-full px-4 py-1.5" data-testid="connector-call-line" data-status={status}>
      {children}
    </div>
  )
}

function Said({ icon, summary, state }: { icon: ReactNode; summary: string; state: string | null }): JSX.Element {
  return (
    <span className="flex min-w-0 items-start gap-2 text-sm leading-5">
      {icon}
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="text-foreground font-medium">{summary}</span>
        {state && <span className="text-muted-foreground">{` · ${state}`}</span>}
      </span>
    </span>
  )
}

function DecidedBy({ proposal: { status, decidedAt, decidedByName } }: { proposal: ProposalOfKind<'operation'> }): JSX.Element | null {
  const t = useTranslations(connectorChatCopy)
  const tChat = useTranslations(chatCopy)
  const { locale } = useLocale()
  if (!decidedAt) return null
  const by = { name: decidedByName ?? tChat('cards.proposalReceipt.someone'), when: formatAbsoluteTime(decidedAt, locale) }
  return (
    <p className="card-caption text-muted-foreground" data-testid="connector-call-decided-by">
      {t(status === 'dismissed' ? 'call.declinedBy' : 'call.allowedBy', by)}
    </p>
  )
}
