'use client'

import type { JSX, ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DOCUMENT_HEADER_ICON } from '@/components/ui/document-frame'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { StepDirection } from '../lib/step-key'
import type { PreviewSteps } from './preview-steps'

/** The file before and after the open one, in the order of the list it was opened from. */
export function FileSteps({ steps, onStep }: { steps: PreviewSteps; onStep: (direction: StepDirection) => void }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (!steps.previous && !steps.next) return null
  const press = (direction: StepDirection, label: string, keys: string, icon: ReactNode) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={DOCUMENT_HEADER_ICON}
      disabled={!steps[direction]}
      onClick={() => onStep(direction)}
      aria-label={label}
      aria-keyshortcuts={keys}
      title={label}
      data-step={direction}
      data-testid={`document-view-${direction}`}
      data-attr={`document-view-${direction}`}
    >
      {icon}
    </Button>
  )
  return (
    <div className="flex shrink-0 items-center @max-md:hidden pointer-coarse:@max-2xl:hidden" data-testid="document-view-steps">
      {press('previous', t('preview.previousFile'), 'ArrowLeft', <ChevronLeft className="size-4" aria-hidden />)}
      {steps.total !== null && (
        <span aria-hidden className="text-muted-foreground px-1 text-xs tabular-nums">
          {steps.position} / {steps.total}
        </span>
      )}
      {press('next', t('preview.nextFile'), 'ArrowRight', <ChevronRight className="size-4" aria-hidden />)}
    </div>
  )
}
