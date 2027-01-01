'use client'

import { useState, type ComponentProps, type ReactNode } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { CONTROL_HEIGHT, WRAPPING_LABEL } from '@/components/ui/control-height'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { formatAbsoluteTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ProposedChangeKind, ProposedChangeStatus } from '@/lib/proposals/types'
import type { ApplyDecision } from '../hooks/proposal-transport'
import type { ProposalOfKind, ServerProposal } from '../hooks/use-server-proposal'
import { DECISION_BUTTON, DECISION_ROW, PINNED_DECISION, PINNED_DECISION_FILL, PINNED_DECISION_GROUND, PINNED_DECISION_GROUND_TINT, PINNED_DECISION_ROW } from './card-chrome'
import { ProposalShell } from './ProposalShell'
import { StackedLabel } from '@/components/ui/stacked-label'

type ProposalTone = ComponentProps<typeof ProposalShell>['tone']

const STATUS_TONE: Record<ProposedChangeStatus, ProposalTone> = {
  proposed: 'pending',
  applied: 'accepted',
  partially_applied: 'accepted',
  failed: 'dismissed',
  dismissed: 'dismissed',
}

const HEADLINE_CLASS: Record<ProposedChangeStatus, string> = {
  proposed: 'text-foreground text-sm',
  applied: 'text-foreground text-sm',
  partially_applied: 'text-foreground text-sm',
  failed: 'text-destructive text-sm',
  dismissed: 'text-muted-foreground text-sm',
}

export interface ProposalReceiptProps<K extends ProposedChangeKind> {
  server: ServerProposal<K>
  eyebrow?: ReactNode
  leadingIcon?: ReactNode
  title?: string
  lead?: ReactNode
  open: ReactNode
  headline: (proposal: ProposalOfKind<K>) => string
  decidedTone?: ProposalTone
  /** Why it cannot be decided, in the words of the card; takes the place of the general sentence. */
  refusal?: string | null
  decidedBody?: (proposal: ProposalOfKind<K>) => ReactNode
  alternative?: { label: string; working: string; body: ApplyDecision }
  acceptBlocked?: string
  accept?: { label: string; working: string; body?: ApplyDecision } | null
  prompt?: string | null
  footnote?: string
  oneButton?: boolean
  after?: ReactNode
  /** For a proposal that is its own picture: no fill around it, and its decision under the title. */
  bare?: boolean
  dismissLabel?: string
  decidedLine?: (proposal: ProposalOfKind<K>, by: { name: string; when: string }) => string
  quietDismiss?: boolean
  /** A third way out beside the two decisions, such as asking for another draft. */
  beside?: ReactNode
  pinnedDecision?: boolean
  atDecision?: ReactNode
}

const Pinned = ({ when, children }: { when: boolean; children: ReactNode }): ReactNode =>
  when ? (
    <div className={PINNED_DECISION} data-pinned="">
      <div className={PINNED_DECISION_GROUND} aria-hidden>
        <div className={PINNED_DECISION_GROUND_TINT} />
      </div>
      <div className={PINNED_DECISION_FILL}>{children}</div>
    </div>
  ) : (
    children
  )

const WithIcon = ({ icon, children }: { icon: ReactNode; children: string }): ReactNode =>
  icon ? (
    <span className="flex items-start gap-2">
      {icon}
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  ) : (
    children
  )

export function ProposalReceipt<K extends ProposedChangeKind>({
  server,
  eyebrow,
  leadingIcon,
  title,
  lead,
  open,
  headline,
  decidedTone,
  refusal,
  decidedBody,
  alternative,
  acceptBlocked,
  accept,
  prompt,
  footnote,
  oneButton = false,
  after,
  bare = false,
  dismissLabel,
  decidedLine,
  beside,
  quietDismiss = false,
  pinnedDecision = false,
  atDecision,
}: ProposalReceiptProps<K>) {
  const t = useTranslations(chatCopy)
  const { locale } = useLocale()
  const { proposal, problem, refusalCode, busy, overtaken, decide } = server
  const [viaAlternative, setViaAlternative] = useState(false)
  const shell = bare ? 'bg-transparent p-0' : undefined
  const row = cn(DECISION_ROW, bare && 'sm:justify-start')
  const buttonRow = pinnedDecision ? PINNED_DECISION_ROW : oneButton ? 'flex flex-wrap items-center gap-2' : row
  const reading = !proposal && !problem

  if (proposal && proposal.status !== 'proposed') {
    const { status } = proposal
    const attempted = status === 'applied' && decidedTone === 'dismissed' ? 'failed' : status
    const by = proposal.decidedAt && {
      name: proposal.decidedByName ?? t('cards.proposalReceipt.someone'),
      when: formatAbsoluteTime(proposal.decidedAt, locale),
    }
    return (
      <ProposalShell tone={decidedTone ?? STATUS_TONE[status]} className={shell}>
        <p className={HEADLINE_CLASS[status]} data-testid="proposal-status" data-status={status}>
          <WithIcon icon={leadingIcon}>{headline(proposal)}</WithIcon>
        </p>
        {decidedBody?.(proposal)}
        {overtaken && (
          <p className="card-caption text-muted-foreground" data-testid="proposal-overtaken">
            {t('cards.proposalReceipt.overtaken')}
          </p>
        )}
        {by && (
          <p className={cn('card-caption text-muted-foreground', bare && 'mt-3')} data-testid="proposal-decided-by">
            {decidedLine?.(proposal, by) ?? t(`cards.proposalReceipt.decidedBy.${attempted}`, by)}
          </p>
        )}
      </ProposalShell>
    )
  }

  const pressed = busy !== null
  const accepting = busy?.action === 'apply' && !viaAlternative && busy.withBody === (accept?.body !== undefined)
  const takingAlternative = busy?.action === 'apply' && viaAlternative
  const applyWaits = pressed || acceptBlocked !== undefined
  const dismissButton = (
    <Button
      type="button"
      variant={oneButton || bare || quietDismiss ? 'ghost' : 'secondary'}
      size={oneButton ? 'default' : 'sm'}
      onClick={() => void decide('dismiss')}
      aria-disabled={pressed || undefined}
      aria-busy={busy?.action === 'dismiss' || undefined}
      className={cn(
        oneButton ? cn(WRAPPING_LABEL.default, 'text-muted-foreground grow', pinnedDecision && 'shrink-0 max-sm:px-3') : DECISION_BUTTON,
        'aria-disabled:cursor-default aria-disabled:opacity-50'
      )}
    >
      {dismissLabel ?? t('cards.proposalReceipt.reject')}
    </Button>
  )
  const noteAtDecision = pinnedDecision && proposal?.canDecide === true
  const note = (
    <>
      {problem && refusal && (
        <p className="text-foreground text-sm" role="status" data-testid="proposal-refused">
          {refusal}
        </p>
      )}
      {/* A refusal the server named is said in its own words, in ink: it is a
          rule holding (a temporary chat keeps nothing), not something that broke. */}
      {/* Mounted with the first answer, so that what the record brings stands at once. */}
      {!reading && (
        <>
          <Arrival>
            {refusal ? null : problem === 'apply' && refusalCode === 'TEMPORARY_CONVERSATION' ? (
              <p className="text-foreground text-sm" role="status" data-testid="proposal-refused" data-code={refusalCode}>
                {t('cards.proposalReceipt.temporaryConversation')}
              </p>
            ) : (
              (problem === 'apply' || problem === 'dismiss') && (
                <p className="text-destructive text-sm">
                  {problem === 'apply' ? t('cards.proposalReceipt.applyError') : t('cards.proposalReceipt.dismissError')}
                </p>
              )
            )}
          </Arrival>

          {proposal?.canDecide && accept !== null && acceptBlocked && (
            <p className="card-caption text-muted-foreground" data-testid="proposal-accept-blocked">
              {acceptBlocked}
            </p>
          )}
        </>
      )}
    </>
  )
  return (
    <ProposalShell tone="pending" reading={reading} className={shell}>
      {eyebrow}
      {title && (
        <p className="text-foreground text-sm font-medium">
          <WithIcon icon={leadingIcon}>{title}</WithIcon>
        </p>
      )}
      {lead}
      <div className={pinnedDecision ? 'flex min-w-0 flex-col gap-3' : 'contents'}>
      {open}

      {/* Why there is nothing to press, stated where the buttons would be:
          the object could not be read, or the server says this reader may not
          decide it (no write access to the project). */}
      {problem === 'load' && !refusal && (
        <p className="card-caption text-muted-foreground" data-testid="proposal-unavailable">
          {t('cards.proposalReceipt.loadError')}
        </p>
      )}
      {proposal && !proposal.canDecide && (
        <p className="card-caption text-muted-foreground" data-testid="proposal-unavailable">
          {t(proposal.canOnlyDismiss ? 'cards.proposalReceipt.targetGone' : 'cards.proposalReceipt.readOnly')}
        </p>
      )}

      {!noteAtDecision && note}

      {reading && (
        <div className="invisible" aria-hidden inert data-testid="proposal-decision-room">
          <Pinned when={pinnedDecision}>
            <div className={buttonRow}>
              {prompt !== null && <p className="text-sm sm:mr-auto">&nbsp;</p>}
              {[accept !== null, alternative !== undefined, true].map(
                (offered, index) =>
                  offered && <span key={index} className={oneButton ? 'h-11 grow' : cn(CONTROL_HEIGHT.sm, DECISION_BUTTON)} />
              )}
            </div>
          </Pinned>
        </div>
      )}

      {proposal?.canDecide && (
        <Pinned when={pinnedDecision}>
          {noteAtDecision && <div className="flex flex-col gap-1 pb-2 empty:hidden">{note}</div>}
          {atDecision}
          <div className={buttonRow}>
            {prompt !== null && (
              <p className="text-muted-foreground text-sm sm:mr-auto">{prompt ?? t('cards.proposalReceipt.prompt')}</p>
            )}
            {accept !== null && (
              <Button
                type="button"
                size={oneButton ? 'lg' : 'sm'}
                onClick={() => {
                  if (applyWaits) return
                  setViaAlternative(false)
                  void decide('apply', accept?.body)
                }}
                aria-disabled={applyWaits || undefined}
                aria-busy={accepting || undefined}
                className={cn(oneButton ? cn(WRAPPING_LABEL.lg, 'min-w-0 grow-[99]', pinnedDecision && 'max-sm:px-2') : DECISION_BUTTON, 'aria-disabled:cursor-default', acceptBlocked && 'aria-disabled:opacity-50')}
              >
                <StackedLabel
                  busy={accepting}
                  idle={accept?.label ?? t('cards.proposalReceipt.accept')}
                  working={accept?.working ?? t('cards.proposalReceipt.applying')}
                />
              </Button>
            )}
            {alternative && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (applyWaits) return
                  setViaAlternative(true)
                  void decide('apply', alternative.body)
                }}
                aria-disabled={applyWaits || undefined}
                aria-busy={takingAlternative || undefined}
                className={cn(DECISION_BUTTON, 'aria-disabled:cursor-default')}
              >
                <StackedLabel
                  busy={takingAlternative}
                  idle={alternative.label}
                  working={alternative.working}
                />
              </Button>
            )}
            {beside}
            {dismissButton}
          </div>
        </Pinned>
      )}
      </div>
      {proposal?.canOnlyDismiss && <div className={row}>{dismissButton}</div>}
      {proposal?.canDecide && footnote && (
        <p className="card-caption text-muted-foreground sm:text-right" data-testid="proposal-footnote">
          {footnote}
        </p>
      )}
      {pinnedDecision && after ? <div className="relative z-[2]">{after}</div> : after}
    </ProposalShell>
  )
}
