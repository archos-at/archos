'use client'

import { useMemo, useState, type JSX } from 'react'
import { AlertTriangle, ExternalLink } from 'lucide-react'
import { allowConnectorTool } from '@/adapters/api/connector-chat-client'
import { Button } from '@/components/ui/button'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { FactLine } from '@/components/ui/fact-line'
import { SectionLabel } from '@/components/ui/section-label'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useTranslations } from '@/i18n'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { connectorIconPath } from '@/lib/connectors/wire'
import { cn } from '@/lib/utils'
import { useConnectorTool, type ConnectorToolRead } from '../hooks/use-connector-tool'
import { useServerProposal, type ServerProposal } from '../hooks/use-server-proposal'
import { connectorAnswersOf, connectorArguments, connectorCallOf, withFailuresWorded } from '../lib/connector-call'
import { DECISION_BUTTON } from './card-chrome'
import { ClampedText } from './ClampedText'
import { ConnectorCallArguments } from './ConnectorCallArguments'
import type { OperationReceiptProps } from './operation-receipts'
import { FailureReasons } from './ProposalReceipts'
import { ProposalReceipt } from './ProposalReceipt'

function WhereItGoes({ read }: { read: ConnectorToolRead }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const tool = read.status === 'loaded' ? read.tool : null
  return (
    <div className="flex flex-col gap-1">
      <FactLine icon={ExternalLink} className="card-caption" testId="connector-call-leaves">
        {read.status === 'loaded' ? t('call.leaves', { connector: read.connector }) : t('call.leavesUnnamed')}
      </FactLine>
      {(tool === null || tool.overwrites) && (
        <FactLine icon={AlertTriangle} tone="warning" className="card-caption" testId="connector-call-warning">
          {t(tool ? 'call.overwrites' : 'call.unchecked')}
        </FactLine>
      )}
    </div>
  )
}

const toggled = (keys: ReadonlySet<string>, key: string): ReadonlySet<string> => {
  const next = new Set(keys)
  if (!next.delete(key)) next.add(key)
  return next
}

export function ConnectorCallReceipt({ proposalId, title, input }: OperationReceiptProps): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const server = useServerProposal(proposalId, 'operation')
  const { proposal } = server
  const shownInput = proposal?.payload.input ?? input
  const call = useMemo(() => connectorCallOf(shownInput), [shownInput])
  const entries = useMemo(() => connectorArguments(call?.arguments ?? shownInput), [call, shownInput])
  const deciding = proposal?.status === 'proposed' && proposal.canDecide
  const read = useConnectorTool(call, deciding)

  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set())
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set())
  const [always, setAlways] = useState<'idle' | 'working' | 'not-saved'>('idle')
  const unread = entries.some((entry) => entry.preview !== null && !seen.has(entry.key))
  const summary = proposal?.payload.summary ?? title

  const allowAlways = async (): Promise<void> => {
    if (!call || unread || always === 'working' || server.busy) return
    setAlways('working')
    try {
      await allowConnectorTool(call.connectorId, call.tool)
    } catch {
      setAlways('not-saved')
      return
    }
    await server.decide('apply')
    setAlways('idle')
  }

  const decision: ServerProposal<'operation'> =
    deciding && read.status === 'loading'
      ? { ...server, proposal: null }
      : always === 'working'
        ? { ...server, busy: { action: 'apply', withBody: true }, decide: async () => undefined }
        : server

  return (
    <ProposalReceipt
      server={decision}
      eyebrow={<SectionLabel>{t('call.eyebrow')}</SectionLabel>}
      leadingIcon={call && <ConnectorIcon name={summary} src={connectorIconPath(call.connectorId)} size={20} />}
      title={summary}
      open={
        <>
          <ConnectorCallArguments
            entries={entries}
            unfolded={unfolded}
            onToggle={(key) => {
              setUnfolded((keys) => toggled(keys, key))
              setSeen((keys) => new Set(keys).add(key))
            }}
          />
          {deciding && read.status !== 'loading' && <WhereItGoes read={read} />}
          {always === 'not-saved' && (
            <p className="text-destructive text-sm" role="alert">
              {t('call.notSaved')}
            </p>
          )}
        </>
      }
      accept={{ label: t('call.allowOnce'), working: t('call.allowing') }}
      acceptBlocked={unread ? t('call.readFirst') : undefined}
      prompt={null}
      beside={
        read.status === 'loaded' &&
        read.tool?.setting === 'approval' && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-attr="connector-call-allow-always"
            onClick={() => void allowAlways()}
            aria-disabled={unread || decision.busy !== null || undefined}
            aria-busy={always === 'working' || undefined}
            className={cn(DECISION_BUTTON, 'aria-disabled:cursor-default', unread && 'aria-disabled:opacity-50')}
          >
            <StackedLabel busy={always === 'working'} idle={t('call.allowAlways')} working={t('call.allowing')} />
          </Button>
        )
      }
      dismissLabel={t('call.decline')}
      decidedLine={({ status }, by) => t(status === 'dismissed' ? 'call.declinedBy' : 'call.allowedBy', by)}
      headline={(decided) => {
        const phrase = decided.status === 'dismissed' ? 'declined' : decided.status === 'failed' ? 'failed' : 'done'
        return t(`call.${phrase}`, { call: decided.payload.summary })
      }}
      decidedBody={(decided) => (
        <>
          <FailureReasons results={withFailuresWorded(decided.results, (failure) => t(`call.failure.${failure}`))} />
          {connectorAnswersOf(decided.results).map((answer, index) => (
            <div key={index} className="my-2 flex flex-col gap-1" data-testid="connector-call-answer">
              <SectionLabel>{t('call.answer')}</SectionLabel>
              <ClampedText lines={3} className="text-muted-foreground text-sm whitespace-pre-wrap">
                {answer}
              </ClampedText>
            </div>
          ))}
        </>
      )}
    />
  )
}
