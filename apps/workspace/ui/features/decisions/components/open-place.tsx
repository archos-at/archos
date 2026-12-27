'use client'

import { useMemo, type JSX } from 'react'
import { ChevronRight } from 'lucide-react'
import { ProjectSectionPlace } from '@/components/shell/project-section-frame'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { cn } from '@/lib/utils'

/** Names the opened folder or decision in the head of the Ablage, with the way back, as an opened folder of files does. */
export function OpenPlace({ folder, number, count, onOpenFolder, onBackToFound }: { folder: string | null; /** Null: the folder itself is open. */ number: number | null; count: string; onOpenFolder: (name: string | null) => void; /** Set when the decision was opened from what a search or a filter found. */ onBackToFound: (() => void) | null }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const place = useMemo(() => {
    const above = [{ id: 'root', label: t('title'), onSelect: () => onOpenFolder(null) }, ...(number !== null && folder !== null ? [{ id: 'folder', label: folder, onSelect: () => onOpenFolder(folder) }] : [])]
    const trail = (
      <span className="flex min-w-0 items-center gap-1.5">
        {above.map(({ id, label, onSelect }, at) => (
          <span key={id} className="flex min-w-0 items-center gap-1.5">
            {at > 0 && <ChevronRight className="size-3 shrink-0" aria-hidden />}
            <button type="button" className={cn('hover:text-foreground rounded-inline block truncate', FOCUS_RING)} onClick={onSelect} data-attr="decision-folder-leave">
              {label}
            </button>
          </span>
        ))}
      </span>
    )
    const { label, onSelect } = above[above.length - 1]
    return { trail, levels: above.toReversed(), up: onBackToFound ? { label: t('search.back'), onSelect: onBackToFound } : { label: t('folders.backTo', { name: label }), onSelect } }
  }, [t, folder, number, onOpenFolder, onBackToFound])
  return <ProjectSectionPlace title={number === null ? (folder ?? t('title')) : t('page.number', { number })} count={count} {...place} />
}
