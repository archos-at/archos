'use client'

import type { JSX } from 'react'
import { FolderInput } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { ChangeBody, useCadChange } from '@/features/cad'
import { useHtmlViewAsk } from '@/features/html-views/view-host'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { chatCopy } from '@/i18n/namespaces/chat'
import { CLAUSE_JOIN } from '@/lib/format'
import type { ProposalOfKind } from '../hooks/use-server-proposal'
import { useServerProposal } from '../hooks/use-server-proposal'
import { filingOf, proposedChangeOf } from '../lib/cad-proposal'
import type { OperationReceiptProps } from './operation-receipts'
import { ProposalReceipt } from './ProposalReceipt'
import { OperationReceipt } from './ProposalReceipts'
import { ProposalShell } from './ProposalShell'

export function CadChangeReceipt(props: OperationReceiptProps): JSX.Element {
  const change = proposedChangeOf(props.input)
  return change ? <ChangeProposal {...props} {...change} /> : <OperationReceipt {...props} />
}

function ChangeProposal({
  proposalId,
  projectId,
  changeId,
}: OperationReceiptProps & { projectId: string; changeId: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const server = useServerProposal(proposalId, 'operation')
  const { change, problem } = useCadChange(projectId, changeId)
  const askInChat = useHtmlViewAsk()
  const onAsk = askInChat ? (text: string) => void askInChat(text) : undefined
  const eyebrow = (
    <SectionLabel>
      {t('change.eyebrow')}
      {change?.cadProjectName ? `${CLAUSE_JOIN}${change.cadProjectName}` : ''}
    </SectionLabel>
  )
  const status = server.proposal?.status ?? 'proposed'
  const decided = status !== 'proposed' && status !== 'dismissed'

  if (change && (decided || change.status !== 'previewed')) {
    return (
      <ProposalShell tone="pending">
        {eyebrow}
        {status === 'failed' && change.status === 'previewed' ? (
          <NotStarted title={change.title} />
        ) : (
          <ChangeBody change={change} onAsk={onAsk} />
        )}
      </ProposalShell>
    )
  }
  const unreadable = change === null && problem !== null
  const empty = change?.changes.length === 0
  return (
    <ProposalReceipt
      server={server}
      eyebrow={eyebrow}
      open={
        change ? (
          <ChangeBody
            change={server.busy?.action === 'apply' ? { ...change, status: 'applying' } : change}
          />
        ) : unreadable ? (
          <p className="text-sm">{t(`problems.${problem}`)}</p>
        ) : (
          <div role="status" aria-label={t('change.loading')} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        )
      }
      accept={
        unreadable || empty ? null : { label: t('change.accept'), working: t('change.accepting') }
      }
      acceptBlocked={change || unreadable ? undefined : t('change.loading')}
      prompt={null}
      footnote={unreadable ? undefined : t('change.dismissMeaning')}
      headline={(proposal) =>
        t(proposal.status === 'dismissed' ? 'change.dismissed' : 'change.decided')
      }
    />
  )
}

function NotStarted({ title }: { title: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <div role="status" className="flex flex-col gap-1 text-sm">
      <p className="font-medium">{t('change.states.refused')}</p>
      <p className="text-muted-foreground">{title}</p>
      <p>{t('change.untouched')}</p>
    </div>
  )
}

export function CadPublishReceipt({ proposalId, input }: OperationReceiptProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const tChat = useTranslations(chatCopy)
  const server = useServerProposal(proposalId, 'operation')
  return (
    <ProposalReceipt
      server={server}
      eyebrow={<SectionLabel>{t('title')}</SectionLabel>}
      title={t('header.file')}
      open={
        <FilingPlace
          input={server.proposal?.payload.input ?? input}
          targets={server.proposal?.targets}
        />
      }
      headline={(proposal) =>
        proposal.status === 'dismissed'
          ? tChat('cards.operationProposal.dismissed')
          : proposal.status === 'failed'
            ? tChat('cards.proposalReceipt.failed')
            : t('work.filed')
      }
    />
  )
}

function FilingPlace({
  input,
  targets,
}: {
  input: Record<string, unknown>
  targets: ProposalOfKind<'operation'>['targets']
}): JSX.Element | null {
  const { projectId, folderId } = filingOf(input)
  const nameOf = (id: string | null): string | null =>
    id ? (targets?.find((target) => target.id === id)?.name ?? null) : null
  const place = [nameOf(projectId), nameOf(folderId)].filter(Boolean).join(CLAUSE_JOIN)
  return place ? <FactLine icon={FolderInput}>{place}</FactLine> : null
}
