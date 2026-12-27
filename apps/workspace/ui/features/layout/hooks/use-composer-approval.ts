import { useCallback, useState, type RefObject } from 'react'
import { useOpenApproval, type ConnectorApprovalPanelProps, type RespondToInteraction } from '@/features/chat/open-approval'

interface ComposerApprovalInput {
  viewerId: string | null | undefined
  mayDecide: boolean
  respond: RespondToInteraction
  textareaRef: RefObject<HTMLTextAreaElement | null>
}

interface ComposerApproval {
  approvalPanel: (ConnectorApprovalPanelProps & { id: string }) | null
  /** Words are no answer here: the message field waits out of sight, with its draft. */
  coversField: boolean
}

/** The yes or no the agent waits for, in place of the message field. */
export function useComposerApproval({ viewerId, mayDecide, respond, textareaRef }: ComposerApprovalInput): ComposerApproval {
  const approval = useOpenApproval(viewerId, respond)
  const [uncoveredFor, setUncoveredFor] = useState<string | null>(null)
  const id = approval?.messageId ?? null
  const onCoversField = useCallback((covers: boolean) => setUncoveredFor(covers ? null : id), [id])
  if (!approval || !mayDecide) return { approvalPanel: null, coversField: false }
  return {
    approvalPanel: {
      id: approval.messageId,
      proposalId: approval.proposalId,
      summary: approval.summary,
      stalledOn: approval.stalledOn,
      field: textareaRef,
      onCoversField,
      onDecidedHere: approval.goOn,
      onDecidedElsewhere: approval.goOnIfStillWaiting,
    },
    coversField: approval.stalledOn === null && uncoveredFor !== approval.messageId,
  }
}
