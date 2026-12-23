'use client'

import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { Kbd } from '@/components/ui/kbd'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useTranslations, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { toolTitleOf } from '@/lib/connectors/tool-title'
import { connectorIconPath } from '@/lib/connectors/icon-path'
import { useDecidedProposals } from '../decided-proposals'
import { useEscape, useFocusFromField } from '../hooks/use-approval-focus'
import { useConnectorCall, type ConnectorCallDecision } from '../hooks/use-connector-call'
import { DECISION_BUTTON } from './card-chrome'
import { AllowAlways, ConnectorCallRequest } from './ConnectorCallParts'
import { SentArea } from './SentArea'

/** A press aimed at what stood here a moment ago allows nothing. */
export const JUST_APPEARED_MS = 400
const REREAD_MS = 4000

const ABOVE_FIELD = 'border-border -mx-3 -mt-2.5 mb-2 flex flex-col gap-2 border-b px-2 pt-2 pb-2 @min-[40rem]/chat:-mx-4'
const ACTIONS = 'flex flex-col-reverse gap-2 @min-[28rem]:flex-row @min-[28rem]:items-center @min-[28rem]:justify-end'

type Decision = 'once' | 'always' | 'declined'

export interface ConnectorApprovalPanelProps {
  proposalId: string
  summary: string
  /** The words of a decision that no work followed. */
  stalledOn: string | null
  field: RefObject<HTMLElement | null>
  onCoversField: (covers: boolean) => void
  onDecidedHere: (words: string) => void
  /** Sends it on after a decision made elsewhere; false when it could not. */
  onDecidedElsewhere: (words: string) => Promise<boolean>
}

interface PanelProps {
  label: string
  coversField: boolean
  icon?: ReactNode
  heading: ReactNode
  body?: ReactNode
  actions?: ReactNode
}

const Title = ({ children }: { children: string }): JSX.Element => (
  <h3 className="text-sm font-medium text-pretty [overflow-wrap:anywhere]">{children}</h3>
)

function Panel({ ref, label, coversField, icon, heading, body, actions }: PanelProps & { ref?: RefObject<HTMLElement | null> }): JSX.Element {
  const row = actions ? <div className={ACTIONS}>{actions}</div> : null
  return (
    <section ref={ref} tabIndex={-1} aria-label={label} data-testid="connector-approval" className="outline-none!">
      <div className={ABOVE_FIELD}>
        <header className="flex items-start gap-2 pl-2">
          {icon}
          <div className="min-w-0 flex-1 py-1.5" aria-live="polite">
            {heading}
          </div>
        </header>
        {body && <div className="flex flex-col gap-2 px-2 pb-1">{body}</div>}
        {!coversField && row && <div className="px-2 pb-1">{row}</div>}
      </div>
      {coversField && row}
    </section>
  )
}

function GoOn({ words, onDecidedElsewhere }: { words: string } & Pick<ConnectorApprovalPanelProps, 'onDecidedElsewhere'>): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const [busy, setBusy] = useState(false)
  const goOn = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    await onDecidedElsewhere(words)
    setBusy(false)
  }
  return (
    <Panel
      label={t('approval.stalled')}
      coversField={false}
      heading={<Title>{t('approval.stalled')}</Title>}
      actions={
        <Button
          type="button"
          size="sm"
          data-attr="connector-approval-go-on"
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          className={DECISION_BUTTON}
          onClick={() => void goOn()}
        >
          {t('approval.goOn')}
        </Button>
      }
    />
  )
}

export function ConnectorApprovalPanel(props: ConnectorApprovalPanelProps): JSX.Element {
  const [unsent, setUnsent] = useState<string | null>(null)
  const words = props.stalledOn ?? unsent
  const { onCoversField } = props
  useLayoutEffect(() => {
    if (words !== null) onCoversField(false)
  }, [words, onCoversField])
  return words === null ? (
    <ApprovalRequest {...props} onUnsent={setUnsent} />
  ) : (
    <GoOn words={words} onDecidedElsewhere={props.onDecidedElsewhere} />
  )
}

interface ApprovalRequestProps extends ConnectorApprovalPanelProps {
  onUnsent: (words: string) => void
}

function ApprovalRequest({ proposalId, summary, field, onCoversField, onDecidedHere, onDecidedElsewhere, onUnsent }: ApprovalRequestProps): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const call = useConnectorCall(proposalId, { summary })
  const { proposal, problem, busy, overtaken, refresh, decide } = call.server
  const panel = useRef<HTMLElement>(null)
  const pressed = useRef<Decision | null>(null)
  const saidOnce = useRef(false)

  const decided = busy === null && proposal !== null && proposal.status !== 'proposed' ? proposal.status : null
  const canDecline = proposal?.canDecide === true || proposal?.canOnlyDismiss === true
  const notNow = proposal?.status === 'proposed' && !canDecline
  const coversField = problem !== 'load' && !notNow
  const asks = canDecline && decided === null && (!call.deciding || call.read.status !== 'loading')

  useLayoutEffect(() => onCoversField(coversField), [coversField, onCoversField])
  useFocusFromField(panel, field, coversField)

  useEffect(() => {
    if (!notNow) return
    const reread = setInterval(refresh, REREAD_MS)
    return () => clearInterval(reread)
  }, [notNow, refresh])

  useEffect(() => {
    if (decided === null || saidOnce.current) return
    saidOnce.current = true
    const how: Decision = decided === 'dismissed' ? 'declined' : pressed.current === 'always' ? 'always' : 'once'
    const words = t(`approval.reply.${how}`)
    if (pressed.current !== null && !overtaken) return onDecidedHere(words)
    void onDecidedElsewhere(words).then((sent) => {
      if (!sent) onUnsent(words)
    })
  }, [decided, overtaken, onDecidedHere, onDecidedElsewhere, onUnsent, t])

  const runs = busy?.action === 'apply'
  const setRunning = useDecidedProposals((state) => state.setRunning)
  useEffect(() => {
    if (!runs) return
    setRunning(proposalId)
    return () => setRunning(null)
  }, [runs, proposalId, setRunning])

  const askedAt = useRef(Number.POSITIVE_INFINITY)
  useEffect(() => {
    askedAt.current = asks ? performance.now() : Number.POSITIVE_INFINITY
  }, [asks])

  const press = (how: Decision, run: () => Promise<void>): void => {
    if (busy !== null || !asks) return
    if (how !== 'declined' && (call.unread || performance.now() - askedAt.current < JUST_APPEARED_MS)) return
    pressed.current = how
    void run()
  }
  const decline = (): void => press('declined', () => decide('dismiss'))
  useEscape(panel, asks && busy === null ? decline : null)

  const heading = headingOf(call, t)
  if (decided !== null) {
    return <Panel ref={panel} label={heading} coversField heading={<Quiet>{t('approval.goingOn')}</Quiet>} />
  }
  if (problem === 'load' || notNow) {
    return (
      <Panel
        ref={panel}
        label={heading}
        coversField={false}
        heading={<Title>{t(notNow ? 'approval.notNow' : 'approval.unreadable')}</Title>}
        actions={!notNow && <Retry onRetry={refresh} />}
      />
    )
  }
  if (!asks) {
    return <Panel ref={panel} label={t('approval.loading')} coversField heading={<Quiet late>{t('approval.loading')}</Quiet>} />
  }
  return (
    <Panel
      ref={panel}
      label={heading}
      coversField
      icon={
        call.call && (
          <ConnectorIcon className="mt-1.5" name={call.summary} src={connectorIconPath(call.call.connectorId)} size={20} />
        )
      }
      heading={<Title>{heading}</Title>}
      body={
        <>
          <ConnectorCallRequest call={call} area={SentArea} />
          <WhyNothingRan call={call} />
        </>
      }
      actions={
        <>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-attr="connector-approval-decline"
            aria-keyshortcuts="Escape"
            aria-disabled={busy !== null || undefined}
            aria-busy={busy?.action === 'dismiss' || undefined}
            className={`${DECISION_BUTTON} aria-disabled:cursor-default aria-disabled:opacity-50`}
            onClick={decline}
          >
            {t('call.decline')}
            <Kbd aria-hidden className="phone:hidden pointer-coarse:hidden -mr-1 h-5 px-1">
              Esc
            </Kbd>
          </Button>
          {call.offersAlways && <AllowAlways call={call} onAllow={() => press('always', call.allowAlways)} />}
          {proposal?.canDecide && (
            <Button
              type="button"
              size="sm"
              data-attr="connector-approval-allow-once"
              aria-disabled={call.unread || busy !== null || undefined}
              aria-busy={(busy?.action === 'apply' && !busy.withBody) || undefined}
              className={`${DECISION_BUTTON} aria-disabled:cursor-default ${call.unread || (busy && !(runs && !busy.withBody)) ? 'aria-disabled:opacity-50' : ''}`}
              onClick={() => press('once', () => decide('apply'))}
            >
              <StackedLabel busy={busy?.action === 'apply' && !busy.withBody} idle={t('call.allowOnce')} working={t('call.allowing')} />
            </Button>
          )}
        </>
      }
    />
  )
}

function headingOf({ read, summary }: ConnectorCallDecision, t: Translator): string {
  if (read.status !== 'loaded' || !read.tool) return t('approval.wantsUnnamed', { call: summary })
  return t('approval.wants', { tool: toolTitleOf(read.tool), connector: read.connector })
}

const Quiet = ({ late = false, children }: { late?: boolean; children: string }): JSX.Element => (
  <p className={late ? 'text-muted-foreground animate-in fade-in-0 fill-mode-backwards text-sm delay-300 motion-reduce:animate-none' : 'text-muted-foreground text-sm'}>
    {children}
  </p>
)

function Retry({ onRetry }: { onRetry: () => void }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  return (
    <Button type="button" variant="secondary" size="sm" data-attr="connector-approval-retry" className={DECISION_BUTTON} onClick={onRetry}>
      {t('approval.retry')}
    </Button>
  )
}

function WhyNothingRan({ call }: { call: ConnectorCallDecision }): JSX.Element | null {
  const t = useTranslations(connectorChatCopy)
  const tChat = useTranslations(chatCopy)
  const { proposal, problem, refusalCode, busy } = call.server
  if (problem === 'apply' && refusalCode === 'TEMPORARY_CONVERSATION') {
    return <p className="text-sm" role="alert">{tChat('cards.proposalReceipt.temporaryConversation')}</p>
  }
  if (problem === 'apply' || problem === 'dismiss') {
    return (
      <p className="text-destructive text-sm" role="alert">
        {t('approval.notReached')}
      </p>
    )
  }
  if (proposal?.canOnlyDismiss) return <p className="card-caption text-muted-foreground">{tChat('cards.proposalReceipt.targetGone')}</p>
  if (call.unread && busy === null) return <p className="card-caption text-muted-foreground">{t('call.readFirst')}</p>
  return null
}
