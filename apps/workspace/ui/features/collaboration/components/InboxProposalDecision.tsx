'use client'

import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { RequestError } from '@/lib/api/json-client'
import type { ProposalResponse, ProposedChangeView } from '@/lib/proposals/types'
import { CAD_CHANGE_APPLY } from '@/shared/cards/model-change'
import { NORM_DECISION_CLIENT } from './InboxNormSuggestionDecision'

export interface InboxProposalClient {
  read: (proposalId: string) => Promise<ProposalResponse>
  apply: (proposalId: string) => Promise<ProposalResponse>
  dismiss: (proposalId: string) => Promise<ProposalResponse>
}

const PROPOSAL_CLIENT: InboxProposalClient = { ...NORM_DECISION_CLIENT, apply: (proposalId) => NORM_DECISION_CLIENT.apply(proposalId, {}) }

/** What a line of summary says in full. Anything that needs its preview is decided where the preview is. */
const DECIDED_HERE: ReadonlySet<string> = new Set(['file_operation', 'memory'])

const OperationProposalReceipt = dynamic(() => import('@/features/cards').then((cards) => cards.OperationProposalReceipt))

/** Proposed by a program outside, an Archicad change has no conversation that shows its card. */
const cardShownHere = (proposal: ProposedChangeView): OperationProposal | null =>
  proposal.kind === 'operation' && proposal.originConversationId === null && proposal.payload.operation === CAD_CHANGE_APPLY ? proposal : null

type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>
type Standing = 'open' | 'busy' | 'applied' | 'dismissed' | 'stale' | 'failed'

export function InboxProposalDecision({ proposalId, onDecided, client = PROPOSAL_CLIENT }: { proposalId: string; onDecided?: () => void; client?: InboxProposalClient }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const [decidable, setDecidable] = useState(false)
  const [standing, setStanding] = useState<Standing>('open')
  const [drawn, setDrawn] = useState<OperationProposal | null>(null)

  useEffect(() => {
    let live = true
    client.read(proposalId).then(
      ({ proposal }) => {
        if (!live) return
        setDecidable(proposal.status === 'proposed' && proposal.canDecide === true && DECIDED_HERE.has(proposal.kind))
        setDrawn(cardShownHere(proposal))
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [client, proposalId])

  const decide = async (how: 'apply' | 'dismiss'): Promise<void> => {
    setStanding('busy')
    try {
      const { proposal } = await client[how](proposalId)
      const failed = proposal.results?.some((result) => !result.ok) ?? false
      setStanding(failed ? 'failed' : how === 'apply' ? 'applied' : 'dismissed')
      if (!failed) onDecided?.()
    } catch (error) {
      setStanding(error instanceof RequestError && error.status === 409 ? 'stale' : 'failed')
    }
  }

  const settled = standing === 'applied' || standing === 'dismissed' || standing === 'stale' ? standing : null
  return (
    <Arrival>
      {drawn ? (
        <OperationProposalReceipt proposalId={drawn.id} title={drawn.payload.summary} operation={drawn.payload.operation} input={drawn.payload.input} />
      ) : !decidable ? null : settled ? (
        <p role="status" className="arrives text-muted-foreground flex min-h-8 items-center text-sm" data-testid="inbox-proposal-decided">
          {t(`inbox.proposal.${settled}`)}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2" data-testid="inbox-proposal-decision">
          <Button size="sm" disabled={standing === 'busy'} onClick={() => void decide('apply')} data-testid="inbox-proposal-apply" data-attr="inbox-proposal-apply">
            {t('inbox.proposal.apply')}
          </Button>
          <Button size="sm" variant="secondary" disabled={standing === 'busy'} onClick={() => void decide('dismiss')} data-testid="inbox-proposal-dismiss" data-attr="inbox-proposal-dismiss">
            {t('inbox.proposal.dismiss')}
          </Button>
          {standing === 'failed' && (
            <p role="alert" className="arrives text-error text-xs">
              {t('inbox.proposal.failed')}
            </p>
          )}
        </div>
      )}
    </Arrival>
  )
}
