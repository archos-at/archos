'use client'

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useProposalTransport } from '../hooks/proposal-transport'

export type ProposalReadiness = 'ready' | 'waiting' | 'closed'

interface ProposalGroup {
  report: (proposalId: string, readiness: ProposalReadiness) => void
  applied: number
}

const ProposalGroupContext = createContext<ProposalGroup | null>(null)

export function useProposalGroup(): ProposalGroup | null {
  return useContext(ProposalGroupContext)
}

export function OperationProposalGroup({ count, children }: { count: number; children: ReactNode }) {
  const t = useTranslations(chatCopy)
  const transport = useProposalTransport()
  const [readiness, setReadiness] = useState<ReadonlyMap<string, ProposalReadiness>>(() => new Map())
  const [applied, setApplied] = useState(0)
  const [busy, setBusy] = useState(false)
  const [refusals, setRefusals] = useState<readonly string[]>([])
  const [unknown, setUnknown] = useState(false)
  const report = useCallback((proposalId: string, state: ProposalReadiness) => {
    setReadiness((now) => (now.get(proposalId) === state ? now : new Map(now).set(proposalId, state)))
  }, [])
  const group = useMemo<ProposalGroup>(() => ({ report, applied }), [report, applied])
  const ids = [...readiness].filter(([, state]) => state === 'ready').map(([id]) => id)
  const waiting = [...readiness.values()].includes('waiting')
  const [anyWasOpen, setAnyWasOpen] = useState(false)
  if (!anyWasOpen && (waiting || ids.length > 0)) setAnyWasOpen(true)

  const applyAll = async () => {
    if (busy || ids.length === 0 || !transport.applyMany) return
    setBusy(true)
    setRefusals([])
    setUnknown(false)
    try {
      const { results } = await transport.applyMany(ids)
      setRefusals(results.flatMap((result) => ('error' in result ? [result.error] : [])))
    } catch {
      setUnknown(true)
    } finally {
      setBusy(false)
      setApplied((now) => now + 1)
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="operation-proposal-group">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionLabel>{t('cards.operationProposal.group.title', { count })}</SectionLabel>
        {transport.applyMany && (
          <Button size="sm" onClick={() => void applyAll()} disabled={busy || ids.length === 0} data-testid="operation-proposal-apply-all">
            <StackedLabel busy={busy} idle={t('cards.operationProposal.group.acceptAll')} working={t('cards.operationProposal.group.applying')} />
          </Button>
        )}
      </div>
      <p className="card-caption text-muted-foreground">{t('cards.operationProposal.group.note')}</p>
      {anyWasOpen && (
        ids.length === 0 && waiting && (
        <p className="card-caption text-muted-foreground" data-testid="operation-proposal-group-waiting">
          {t('cards.operationProposal.group.nothingReady')}
        </p>
      )
      )}
      <Arrival>
        {refusals.length > 0 && (
          <div role="alert" className="card-caption text-destructive" data-testid="operation-proposal-group-refused">
            <p>{t('cards.operationProposal.group.refused', { count: refusals.length })}</p>
            <ul className="list-disc pl-4">
              {[...new Set(refusals)].map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
      </Arrival>
      <Arrival>
        {unknown && (
          <p role="alert" className="card-caption text-destructive" data-testid="operation-proposal-group-unknown">
            {t('cards.operationProposal.group.unknown')}
          </p>
        )}
      </Arrival>
      <ProposalGroupContext.Provider value={group}>{children}</ProposalGroupContext.Provider>
    </div>
  )
}
