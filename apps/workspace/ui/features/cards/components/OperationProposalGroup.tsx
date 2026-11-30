'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'

const ApplyAllRequest = createContext(0)

export function useApplyAllRequest(): number {
  return useContext(ApplyAllRequest)
}

export function OperationProposalGroup({ count, children }: { count: number; children: ReactNode }) {
  const t = useTranslations(chatCopy)
  const [request, setRequest] = useState(0)
  return (
    <div className="flex flex-col gap-2" data-testid="operation-proposal-group">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionLabel>{t('cards.operationProposal.group.title', { count })}</SectionLabel>
        <Button size="sm" onClick={() => setRequest((now) => now + 1)} data-testid="operation-proposal-apply-all">
          {t('cards.operationProposal.group.acceptAll')}
        </Button>
      </div>
      <p className="card-caption text-muted-foreground">{t('cards.operationProposal.group.note')}</p>
      <ApplyAllRequest.Provider value={request}>{children}</ApplyAllRequest.Provider>
    </div>
  )
}
