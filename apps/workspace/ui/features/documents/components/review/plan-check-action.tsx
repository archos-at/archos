'use client'

import { useState, type JSX } from 'react'
import { GitCompareArrows } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import { PlanCheckDialog, type PlanCheckFile } from '@/features/plan-checks'

/** "Check plans…" in the review's header: a plan check that starts from the document under review. */
export function PlanCheckAction({ projectId, file }: { projectId: string; file: PlanCheckFile }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 gap-1.5 pointer-coarse:h-11"
        onClick={() => setOpen(true)}
        title={t('action.compareHint')}
        data-testid="review-plan-check"
        data-attr="review-plan-check"
      >
        <GitCompareArrows className="size-3.5" aria-hidden />
        <span className="max-sm:sr-only">{t('action.compareFromReview')}</span>
      </Button>
      {open && <PlanCheckDialog open onOpenChange={setOpen} projectId={projectId} files={[file]} />}
    </>
  )
}
