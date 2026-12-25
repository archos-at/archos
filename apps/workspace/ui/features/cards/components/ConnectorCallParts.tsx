'use client'

import { Fragment, type ElementType, type JSX, type ReactNode } from 'react'
import { AlertTriangle, ExternalLink, Info } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { FactLine } from '@/components/ui/fact-line'
import { SectionLabel } from '@/components/ui/section-label'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useTranslations } from '@/i18n'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import type { ProposedChangeResult } from '@/lib/proposals/types'
import { cn } from '@/lib/utils'
import type { ConnectorCallDecision } from '../hooks/use-connector-call'
import type { ConnectorToolRead } from '../hooks/use-connector-tool'
import { connectorAnswersOf, withFailuresWorded } from '../lib/connector-call'
import { DECISION_BUTTON } from './card-chrome'
import { ClampedText } from './ClampedText'
import { ConnectorCallArguments } from './ConnectorCallArguments'
import { FailureReasons } from './ProposalReceipts'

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
      {tool?.setting === 'allow' && (
        <FactLine icon={Info} className="card-caption" testId="connector-call-asks-anyway">
          {t('call.asksAnyway')}
        </FactLine>
      )}
    </div>
  )
}

/** What a yes sends and where it goes. */
export function ConnectorCallRequest({ call, area: Area = Fragment }: { call: ConnectorCallDecision; area?: ElementType<{ children: ReactNode }> }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  return (
    <>
      <Area>
        <ConnectorCallArguments entries={call.entries} unfolded={call.unfolded} onToggle={call.toggle} />
      </Area>
      {call.deciding && call.read.status !== 'loading' && <WhereItGoes read={call.read} />}
      <Arrival>
        {call.always === 'not-saved' && (
          <p className="text-destructive text-sm" role="alert">
            {t('call.notSaved')}
          </p>
        )}
      </Arrival>
    </>
  )
}

export function AllowAlways({ call, onAllow }: { call: ConnectorCallDecision; onAllow: () => void }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const working = call.always === 'working'
  const busy = call.server.busy !== null
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      data-attr="connector-call-allow-always"
      onClick={onAllow}
      aria-disabled={call.unread || busy || undefined}
      aria-busy={working || undefined}
      className={cn(DECISION_BUTTON, 'aria-disabled:cursor-default', (call.unread || (busy && !working)) && 'aria-disabled:opacity-50')}
    >
      <StackedLabel busy={working} idle={t('call.allowAlways')} working={t('call.allowing')} />
    </Button>
  )
}

export function ConnectorCallFailure({ results }: { results: readonly ProposedChangeResult[] | null }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const worded = withFailuresWorded(results, (failure, said) => {
    const what = t(`call.failure.${failure}`)
    return said ? `${what} ${t('call.said', { said })}` : what
  })
  return <FailureReasons results={worded} />
}

export function ConnectorCallAnswers({ results }: { results: readonly ProposedChangeResult[] | null }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  return (
    <>
      {connectorAnswersOf(results).map((answer, index) => (
        <div key={index} className="my-2 flex flex-col gap-1" data-testid="connector-call-answer">
          <SectionLabel>{t('call.answer')}</SectionLabel>
          <ClampedText lines={3} className="text-muted-foreground text-sm whitespace-pre-wrap">
            {answer}
          </ClampedText>
        </div>
      ))}
    </>
  )
}
