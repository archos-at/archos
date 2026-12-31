'use client'

import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Arrival } from '@/components/motion/height-arrival'
import { useDecidedProposals } from '@/features/cards/decided-proposals'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'
import { dismissProposal, getProposal } from '@/lib/proposals/client'
import type { ProposalResponse, ProposedChangeView } from '@/lib/proposals/types'
import { CONNECTOR_CALL_OPERATION } from '@/shared/cards/connector-call'

const ProposalCard = dynamic(() => import('@/features/cards/proposal-card').then((module) => module.ProposalCard), { ssr: false })

export interface InboxProposalClient {
  read: (proposalId: string) => Promise<ProposalResponse>
  dismiss: (proposalId: string) => Promise<ProposalResponse>
}

const PROPOSAL_CLIENT: InboxProposalClient = { read: getProposal, dismiss: dismissProposal }

export interface InboxProposalDecisionProps {
  item: InboxItemView & { anchorId: string }
  /** The same change, asked for in other chats. */
  same?: readonly InboxItemView[]
  onDecided?: (settled: readonly InboxItemView[]) => void
  client?: InboxProposalClient
}

/** The change in full with its yes and no, where the request is read. */
export function InboxProposalDecision({ item, same = [], onDecided, client = PROPOSAL_CLIENT }: InboxProposalDecisionProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const router = useRouter()
  const proposalId = item.anchorId
  const [proposal, setProposal] = useState<ProposedChangeView | null>(null)
  const decided = useDecidedProposals((state) => state.byId[proposalId])

  useEffect(() => {
    let live = true
    client.read(proposalId).then(
      (read) => live && setProposal(read.proposal),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [client, proposalId])

  const settle = async ({ status, payload }: ProposedChangeView): Promise<void> => {
    if (status === 'failed' || status === 'partially_applied') return
    if (status !== 'dismissed') {
      const { href } = item
      const goesOnInChat = 'operation' in payload && payload.operation === CONNECTOR_CALL_OPERATION && item.resourceType === 'conversation' && href
      toast(t('inbox.proposal.applied'), goesOnInChat ? { description: t('inbox.ask.allowed'), action: { label: t('inbox.ask.openChat'), onClick: () => router.push(href) } } : undefined)
      return onDecided?.([item])
    }
    const others = await Promise.allSettled(same.map((other) => client.dismiss(other.anchorId ?? '')))
    const settled = same.filter((_, index) => others[index].status === 'fulfilled')
    toast(t('inbox.proposal.dismissed'), settled.length < same.length ? { description: t('inbox.ask.othersFailed') } : undefined)
    onDecided?.([item, ...settled])
  }

  const told = useRef(false)
  const settleNow = useRef(settle)
  settleNow.current = settle
  const wasOpen = proposal?.status === 'proposed'
  useEffect(() => {
    if (!wasOpen || !decided || told.current) return
    told.current = true
    void settleNow.current(decided)
  }, [wasOpen, decided])

  return (
    <Arrival>
      {proposal && (
        <div className="flex flex-col gap-3" data-testid="inbox-proposal-decision">
          {same.length > 0 && wasOpen && (
            <p className="text-muted-foreground text-pretty" data-testid="inbox-proposal-same">
              {t('inbox.ask.sameElsewhere', { count: same.length + 1 })}
            </p>
          )}
          <ProposalCard proposal={proposal} about={item.proposal?.names[0]} />
        </div>
      )}
    </Arrival>
  )
}
