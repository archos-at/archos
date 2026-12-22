import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'

export function HiddenBasis({ count = 0 }: { count?: number }): JSX.Element | null {
  const t = useTranslations(tasksCopy)
  if (count === 0) return null
  return (
    <p className="text-meta text-muted-foreground" data-testid="basis-hidden">
      {t('grounding.hiddenDocuments', { count })}
    </p>
  )
}
