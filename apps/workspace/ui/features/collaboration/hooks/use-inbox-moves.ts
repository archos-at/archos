'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { undoable } from '@/components/ui/undo-toast'
import { useUndoableArchive } from '@/hooks/use-undoable-archive'
import { useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { AnnotationRequestError } from '@/lib/annotations/client'
import type { InboxItemView } from '@/lib/inbox/types'
import { isOpenRequest, outlastsDone } from '../lib/inbox-queue'
import { formatReturn } from '../lib/inbox-return-time'
import type { UseInboxListResult } from './use-inbox'
import { ISSUE_CLIENT, issueOf, type InboxIssueClient } from './use-inbox-issue'
import { markOf } from './use-inbox-mark'
import type { InboxMarkClient } from './use-mark-answer'

export interface InboxMoves {
  finish: (item: InboxItemView) => void
  postpone: (item: InboxItemView, until: Date) => void
  bringBack: (item: InboxItemView) => void
  /** Everything of one matter or one project at once, undone at once. */
  finishAll: (items: readonly InboxItemView[], description?: string) => void
  /** Left the list here while the write still waits out its undo. */
  leaving: ReadonlySet<string>
}

/** An annotation or open point given to the reader is theirs to close, so finishing the entry closes it too. */
export const finishesAtSource = (item: InboxItemView): boolean =>
  item.type === 'annotation.assigned_to_you' && isOpenRequest(item) && item.answerIn === 'row' && (markOf(item) !== null || issueOf(item) !== null)

export function useInboxMoves(list: UseInboxListResult, markClient: InboxMarkClient, issueClient: InboxIssueClient = ISSUE_CLIENT): InboxMoves {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const { archive, unarchive, unarchiveAll, archiveMany, snooze, unsnooze, refresh } = list
  const orSay = useCallback(
    async (write: Promise<boolean>): Promise<boolean> => {
      const written = await write
      if (!written) toast.error(t('inbox.errors.actionFailed'))
      return written
    },
    [t]
  )
  const putAway = useUndoableArchive(
    useCallback((itemId: string) => orSay(archive(itemId)), [orSay, archive]),
    { delayMs: 0, takeBack: useCallback((itemId: string) => orSay(unarchive(itemId)), [orSay, unarchive]) }
  )
  const resolving = useRef(new Map<string, InboxItemView>())
  const [postponing, setPostponing] = useState<ReadonlySet<string>>(new Set())

  const setSource = useCallback(
    async (itemId: string, status: 'open' | 'resolved', expectedStatus: 'open' | 'resolved'): Promise<boolean> => {
      const target = resolving.current.get(itemId)
      const mark = target ? markOf(target) : null
      const issue = target ? issueOf(target) : null
      const write = mark
        ? markClient.update(mark.documentId, mark.annotationId, { status, expectedStatus })
        : issue && issueClient.update(issue.projectId, issue.issueId, { status, expectedStatus })
      if (!write) return false
      const written = await write.then(
        () => true,
        (cause: unknown) => (status === 'resolved' && cause instanceof AnnotationRequestError && cause.status === 409 ? 'closed-already' : false)
      )
      if (written === 'closed-already') {
        await orSay(archive(itemId))
        return false
      }
      if (!written) toast.error(t('inbox.mark.failed'))
      void refresh()
      return written
    },
    [archive, issueClient, markClient, orSay, refresh, t]
  )
  const close = useUndoableArchive(
    useCallback((itemId: string) => setSource(itemId, 'resolved', 'open'), [setSource]),
    { takeBack: useCallback((itemId: string) => setSource(itemId, 'open', 'resolved'), [setSource]) }
  )

  const finish = useCallback(
    (item: InboxItemView): void => {
      const atSource = finishesAtSource(item)
      const via = atSource ? close : putAway
      if (atSource) resolving.current.set(item.id, item)
      via.request(item.id)
      const staysOpen = !atSource && outlastsDone(item)
      toast(t(!atSource ? 'inbox.moved.done' : markOf(item) ? 'inbox.moved.closed' : 'inbox.moved.pointClosed'), {
        ...undoable(t('inbox.undo'), () => via.undo(item.id)),
        ...(staysOpen ? { description: t('inbox.moved.staysOpen') } : {}),
      })
    },
    [close, putAway, t]
  )

  const postpone = useCallback(
    (item: InboxItemView, until: Date): void => {
      const before = item.snoozedUntil ?? null
      setPostponing((current) => new Set(current).add(item.id))
      void orSay(snooze(item.id, until.toISOString())).then((done) => {
        setPostponing((current) => new Set([...current].filter((id) => id !== item.id)))
        if (!done) return
        toast(t('inbox.moved.later', { when: formatReturn(until.toISOString(), locale) }), undoable(t('inbox.undo'), () => void orSay(before ? snooze(item.id, before) : unsnooze(item.id))))
      })
    },
    [snooze, unsnooze, orSay, locale, t]
  )

  const bringBack = useCallback(
    (item: InboxItemView): void => {
      void orSay(item.archived ? unarchive(item.id) : unsnooze(item.id)).then((done) => {
        if (done) toast(t(item.actionable ? 'inbox.moved.backToDo' : 'inbox.moved.backToNews'))
      })
    },
    [unarchive, unsnooze, orSay, t]
  )

  const finishAll = useCallback(
    (items: readonly InboxItemView[], description?: string): void => {
      void archiveMany(items.map((item) => item.id)).then((archivedAt) => {
        if (!archivedAt) return void toast.error(t('inbox.errors.actionFailed'))
        toast(t('inbox.moved.done'), { ...undoable(t('inbox.undo'), () => void orSay(unarchiveAll(archivedAt))), ...(description ? { description } : {}) })
      })
    },
    [archiveMany, unarchiveAll, orSay, t]
  )

  const leaving = useMemo(() => new Set([...putAway.pendingIds, ...close.pendingIds, ...postponing]), [putAway.pendingIds, close.pendingIds, postponing])
  return { finish, postpone, bringBack, finishAll, leaving }
}
