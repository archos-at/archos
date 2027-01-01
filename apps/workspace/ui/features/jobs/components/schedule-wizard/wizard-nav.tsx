'use client'

import type { JSX } from 'react'
import { ArrowLeft, ArrowRight, Check, Play } from 'lucide-react'

import { ReceiptWord } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { cn } from '@/lib/utils'

import type { StepKey } from '../../lib/wizard-state'

export function WizardNav({
  step,
  stepIndex,
  blocked,
  blockedReason = null,
  isSubmitting,
  canSubmit,
  onBack,
  onNext,
  editing,
  saveBlocked,
  onSave,
  onRunAfterSave,
}: {
  step: StepKey
  stepIndex: number
  blocked: boolean
  blockedReason?: string | null
  isSubmitting: boolean
  canSubmit: boolean
  onBack: () => void
  onNext: () => void
  /** An automation that exists can be saved from every step; a new one is reviewed first. */
  editing: boolean
  saveBlocked: boolean
  onSave: () => void
  onRunAfterSave: () => void
}): JSX.Element {
  const t = useTranslations(jobsCopy)
  const last = step === 'review'
  const saveWord = (
    <ReceiptWord
      done={isSubmitting}
      word={
        <span className="inline-flex items-center gap-2">
          <Check className="size-4" aria-hidden />
          {editing ? t('builder.save') : t('builder.create')}
        </span>
      }
      doneWord={
        <span className="inline-flex items-center gap-2">
          <Spinner size="sm" aria-hidden />
          {t('builder.saving')}
        </span>
      }
    />
  )

  return (
    <div
      data-testid="wizard-nav"
      className={cn(
        'border-border bg-background sticky bottom-0 z-10 flex items-center justify-between gap-2 border-t pb-3 pt-3',
        last && 'max-sm:flex-col-reverse max-sm:items-stretch',
      )}
    >
      <Button
        type="button"
        variant="ghost"
        onClick={onBack}
        className={cn(last && 'max-sm:justify-center')}
      >
        <ArrowLeft className="size-4" aria-hidden />
        {stepIndex === 0 ? t('builder.cancel') : t('builder.back')}
      </Button>
      {last ? (
        <div key="submit" className="arrives flex items-center gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
          {blockedReason && (
            <span className="text-meta text-muted-foreground min-w-0 text-right" data-testid="wizard-next-reason">
              {blockedReason}
            </span>
          )}
          {/* Secondary, and never the busy one: exactly one control shows the
              spinner so a reader is never asked which of two buttons is the
              one that is working. Both are disabled while it saves. */}
          <Button
            type="submit"
            variant="secondary"
            disabled={blocked || !canSubmit || isSubmitting}
            onClick={onRunAfterSave}
            data-testid="wizard-save-and-run"
          >
            <Play className="size-4" aria-hidden />
            {editing ? t('builder.saveAndRun') : t('builder.createAndRun')}
          </Button>
          <Button type="submit" disabled={blocked || !canSubmit || isSubmitting} aria-busy={isSubmitting} data-attr="job-save">
            {saveWord}
          </Button>
        </div>
      ) : (
        <div key="next" className="arrives flex min-w-0 items-center gap-3">
          {blockedReason && (
            <span className="text-meta text-muted-foreground min-w-0 text-right" data-testid="wizard-next-reason">
              {blockedReason}
            </span>
          )}
          <Button type="button" variant={editing ? 'secondary' : 'default'} className={cn(editing && 'max-sm:hidden')} onClick={onNext} disabled={blocked} data-testid="wizard-next">
            {t('builder.next')}
            <ArrowRight className="size-4" aria-hidden />
          </Button>
          {editing && (
            <Button type="button" onClick={onSave} disabled={blocked || saveBlocked || !canSubmit || isSubmitting} aria-busy={isSubmitting} data-testid="wizard-save">
              {saveWord}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
