'use client'

import { useMemo, type JSX } from 'react'
import { ProjectSectionPlace } from '@/components/shell/project-section-frame'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { cn } from '@/lib/utils'

/** Names the opened folder in the head of the Ablage, with the way back, as an opened folder of files does. */
export function OpenFolder({ name, count, onLeave }: { name: string; count: string; onLeave: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const trail = useMemo(
    () => (
      <button type="button" className={cn('hover:text-foreground rounded-inline block truncate', FOCUS_RING)} onClick={onLeave} data-attr="decision-folder-leave">
        {t('title')}
      </button>
    ),
    [t, onLeave]
  )
  const up = useMemo(() => ({ label: t('folders.back'), onSelect: onLeave }), [t, onLeave])
  const levels = useMemo(() => [{ id: 'root', label: t('title'), onSelect: onLeave }], [t, onLeave])
  return <ProjectSectionPlace title={name} trail={trail} levels={levels} up={up} count={count} />
}
