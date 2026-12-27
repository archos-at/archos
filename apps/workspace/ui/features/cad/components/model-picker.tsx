'use client'

import type { JSX } from 'react'
import { ArrowRight, Building2 } from 'lucide-react'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadModelView } from '@/lib/cad/wire'
import { CLAUSE_JOIN } from '@/lib/format'
import { cn } from '@/lib/utils'
import { MODEL_CONTENT } from '@/lib/analytics/posthog-config'

/** Several models could be meant: the person points at theirs, nothing is guessed. */
export function ModelPicker({
  models,
  onPick,
  className,
}: {
  models: readonly CadModelView[]
  onPick: (instanceId: string) => void
  className?: string
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const onSeveralComputers = new Set(models.map((model) => model.deviceId)).size > 1
  return (
    <div
      className={cn('mx-auto flex w-full max-w-md min-h-0 flex-1 flex-col justify-center gap-4 overflow-y-auto px-4 py-6', className)}
      data-testid="cad-station"
      data-state="several"
      {...MODEL_CONTENT}
    >
      <h2 className="text-section text-center text-balance">{t('several.title')}</h2>
      <ul className="flex flex-col gap-2">
        {models.map((model) => (
          <li key={model.instanceId}>
            <button
              type="button"
              onClick={() => onPick(model.instanceId)}
              data-attr="cad-model-pick"
              className={cn(
                'bg-sheet hover:bg-sheet-hover rounded-surface flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left shadow-sm',
                FOCUS_RING_INSET
              )}
            >
              <Building2 className="text-muted-foreground size-5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="text-name block [overflow-wrap:anywhere]">
                  {model.projectName || t('connect.untitled')}
                </span>
                <span className="text-meta text-muted-foreground block [overflow-wrap:anywhere]">
                  {[
                    model.linkedProjectName ?? t('several.unlinked'),
                    onSeveralComputers ? model.deviceName : null,
                  ]
                    .filter(Boolean)
                    .join(CLAUSE_JOIN)}
                </span>
              </span>
              <ArrowRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
