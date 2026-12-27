'use client'

import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { readRevisionChanges } from '@/lib/drawing-reviews/client'
import type { ChangeView } from '@/lib/drawing-reviews/changes-wire'

export type RevisionChangesLoad = (documentId: string) => Promise<{ changes: readonly ChangeView[] }>

const SHOWN = 4

const guardedFirst = (changes: readonly ChangeView[]): ChangeView[] => [...changes].sort((a, b) => Number(b.guard !== null) - Number(a.guard !== null))

/** What is different on the new revision, in words. Silent where nothing was compared: the item already says so. */
export function InboxRevisionChanges({ documentId, load = readRevisionChanges }: { documentId: string; load?: RevisionChangesLoad }): JSX.Element | null {
  const t = useTranslations(collaborationCopy)
  const [changes, setChanges] = useState<readonly ChangeView[]>([])
  useEffect(() => {
    let live = true
    load(documentId).then(
      (found) => live && setChanges(guardedFirst(found.changes)),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [documentId, load])
  if (changes.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5 text-sm" aria-label={t('inbox.page.changes')} data-testid="inbox-revision-changes">
      {changes.slice(0, SHOWN).map((change) => (
        <li key={change.id} className="text-foreground flex gap-2.5 leading-snug">
          <span aria-hidden className="bg-muted-foreground/50 mt-2 size-1 shrink-0 rounded-full" />
          <span className="min-w-0">
            {change.words}
            {change.area && <span className="text-muted-foreground"> · {change.area}</span>}
          </span>
        </li>
      ))}
      {changes.length > SHOWN && <li className="text-muted-foreground pl-3.5 text-xs">{t('inbox.page.moreChanges', { count: changes.length - SHOWN })}</li>}
    </ul>
  )
}
