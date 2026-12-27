'use client'

import type { JSX } from 'react'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { connectorIconPath } from '@/lib/connectors/icon-path'
import { useConnectorCall } from '../hooks/use-connector-call'
import { endingOf } from '../lib/connector-call'
import { AllowAlways, ConnectorCallAnswers, ConnectorCallFailure, ConnectorCallRequest } from './ConnectorCallParts'
import type { OperationReceiptProps } from './operation-receipts'
import { ProposalReceipt } from './ProposalReceipt'

export function ConnectorCallReceipt({ proposalId, title, input }: OperationReceiptProps): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const call = useConnectorCall(proposalId, { summary: title, input })
  const { server, summary } = call
  return (
    <ProposalReceipt
      server={call.deciding && call.read.status === 'loading' ? { ...server, proposal: null } : server}
      eyebrow={<SectionLabel>{t('call.eyebrow')}</SectionLabel>}
      leadingIcon={call.call && <ConnectorIcon name={summary} src={connectorIconPath(call.call.connectorId)} size={20} />}
      title={summary}
      open={<ConnectorCallRequest call={call} />}
      accept={{ label: t('call.allowOnce'), working: t('call.allowing') }}
      acceptBlocked={call.unread ? t('call.readFirst') : undefined}
      prompt={null}
      beside={call.offersAlways && <AllowAlways call={call} onAllow={() => void call.allowAlways()} />}
      dismissLabel={t('call.decline')}
      decidedLine={({ status }, by) => t(status === 'dismissed' ? 'call.declinedBy' : 'call.allowedBy', by)}
      headline={({ status, payload }) => t(`call.${endingOf(status)}`, { call: payload.summary })}
      decidedBody={({ results }) => (
        <>
          <ConnectorCallFailure results={results} />
          <ConnectorCallAnswers results={results} />
        </>
      )}
    />
  )
}
