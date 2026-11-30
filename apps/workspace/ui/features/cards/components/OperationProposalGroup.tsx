'use client'

import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useProposalTransport } from '../hooks/proposal-transport'

interface ProposalGroup {
  report: (proposalId: string, ready: boolean) => void
  applied: number
}

const ProposalGroupContext = createContext<ProposalGroup | null>(null)

export function useProposalGroup(): ProposalGroup | null {
  return useContext(ProposalGroupContext)
}

export function OperationProposalGroup({ count, children }: { count: number; children: ReactNode }) {
  const t = useTranslations(chatCopy)
  const transport = useProposalTransport()
  const ready = useRef(new Map<string, boolean>())
  const [applied, setApplied] = useState(0)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(0)
  const group = useMemo<ProposalGroup>(
    () => ({ report: (proposalId, isReady) => ready.current.set(proposalId, isReady), applied }),
    [applied]
  )

  const applyAll = async () => {
    const ids = [...ready.current].filter(([, isReady]) => isReady).map(([id]) => id)
    if (busy || ids.length === 0 || !transport.applyMany) return
    setBusy(true)
    setRefused(0)
    try {
      const { results } = await transport.applyMany(ids)
      setRefused(results.filter((result) => 'error' in result).length)
    } catch {
      setRefused(ids.length)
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
          <Button size="sm" onClick={applyAll} disabled={busy} data-testid="operation-proposal-apply-all">
            {busy ? t('cards.operationProposal.group.applying') : t('cards.operationProposal.group.acceptAll')}
          </Button>
        )}
      </div>
      <p className="card-caption text-muted-foreground">{t('cards.operationProposal.group.note')}</p>
      {refused > 0 && (
        <p role="alert" className="card-caption text-destructive" data-testid="operation-proposal-group-refused">
          {t('cards.operationProposal.group.refused', { count: refused })}
        </p>
      )}
      <ProposalGroupContext.Provider value={group}>{children}</ProposalGroupContext.Provider>
    </div>
  )
}
