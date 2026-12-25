'use client'

import type { JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { FieldError } from '@/components/ui/field'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { setDecisionAttachments } from '@/lib/project-decisions/client'
import type { DecisionSourceView, DecisionView } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'

export function TakeOffDialog({ open, projectId, decision, source, readAgain, onClose }: { open: boolean; projectId: string; decision: DecisionView; source: DecisionSourceView; readAgain: () => Promise<void>; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const takeOff = async (): Promise<void> => {
    const done = await run(() => setDecisionAttachments(projectId, decision.id, { revision: decision.revision, takeOff: [source.id] }))
    if (!done) return
    onClose()
    void readAgain()
  }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('attach.takeOffTitle', { name: source.documentName ?? t('attach.nameless') })}
      description={t('attach.takeOffBody')}
      confirmLabel={t('attach.takeOff')}
      cancelLabel={t('cancel')}
      tone="default"
      pending={busy}
      onConfirm={takeOff}
      confirmTestId="decision-take-off-confirm"
    >
      <Arrival>{refused && <FieldError>{t(`refused.${refused}`)}</FieldError>}</Arrival>
    </ConfirmDialog>
  )
}
