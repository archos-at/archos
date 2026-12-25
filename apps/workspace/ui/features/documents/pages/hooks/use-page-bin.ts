'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { useChannel } from '@/features/realtime/use-channel'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { roomEventSchema, type RoomEvent } from '@/lib/annotations/room-types'
import { changeDocuments } from '@/lib/documents/document-changes'
import { RESTORE_FOLDER_FIRST_REASON } from '@/lib/projects/folder-bin-codes'
import { DOCUMENT_NOT_IN_BIN_REASON } from '@/lib/projects/folder-bin-wire'
import { documentRoomChannel } from '../../hooks/use-document-room'
import type { PageWriting } from './use-page-writing'

type BinEvent = Extract<RoomEvent, { kind: 'bin.changed' }>

export interface PageInBin {
  readonly how: 'alone' | 'withPage' | 'withFolder' | 'absent'
  readonly by: string | null
  readonly restore: (() => Promise<void>) | null
  readonly isRestoring: boolean
}

const NOT_THEIRS: readonly number[] = [403, 404]

const parseBinEvent = (value: unknown): BinEvent | null => {
  const parsed = roomEventSchema.safeParse(value)
  return parsed.success && parsed.data.kind === 'bin.changed' ? parsed.data : null
}

const refusalSchema = z.object({ details: z.object({ reason: z.string(), folderName: z.string().optional() }) })

async function refusalIn(answer: Response): Promise<z.infer<typeof refusalSchema>['details'] | null> {
  const refused = refusalSchema.safeParse(await answer.json().catch(() => null))
  return refused.success ? refused.data.details : null
}

/** Whether the open page went to the bin under its reader, who then sees it as it was and writes on once it is back. */
export function usePageBin(documentId: string, { isAbsent, refresh, flush }: Pick<PageWriting, 'isAbsent' | 'refresh' | 'flush'>): PageInBin | null {
  const t = useTranslations(pagesCopy)
  const [binned, setBinned] = useState<BinEvent | null>(null)
  const [isRestoring, setRestoring] = useState(false)

  const cameBack = useCallback(async (): Promise<void> => {
    await refresh()
    setBinned(null)
    await flush()
  }, [flush, refresh])

  const onEvent = useCallback(
    (event: BinEvent) => {
      if (event.state === 'restored') return void cameBack()
      setBinned(event)
      void refresh()
    },
    [cameBack, refresh]
  )
  useChannel<BinEvent, Record<string, never>>(documentRoomChannel(documentId), { enabled: true, parse: parseBinEvent, onEvent })

  const wasAbsent = useRef(false)
  useEffect(() => {
    if (wasAbsent.current && !isAbsent) {
      setBinned(null)
      void flush()
    }
    wasAbsent.current = isAbsent
  }, [flush, isAbsent])

  const restoredThrough = binned?.documentId ?? null
  const restore = useCallback(async (): Promise<void> => {
    if (!restoredThrough) return
    setRestoring(true)
    try {
      const answer = await changeDocuments(`/api/documents/${encodeURIComponent(restoredThrough)}/restore`, { method: 'POST' })
      const refusal = answer.ok ? null : await refusalIn(answer)
      if (answer.ok || refusal?.reason === DOCUMENT_NOT_IN_BIN_REASON) return await cameBack()
      if (refusal?.reason === RESTORE_FOLDER_FIRST_REASON) return void toast.error(t('inBin.restoreFolderFirst', { folder: refusal.folderName ?? '' }))
      toast.error(t(NOT_THEIRS.includes(answer.status) ? 'inBin.restoreRefused' : 'inBin.restoreFailed'))
    } catch {
      toast.error(t('inBin.restoreFailed'))
    } finally {
      setRestoring(false)
    }
  }, [cameBack, restoredThrough, t])

  return useMemo(() => {
    if (binned) {
      const how = binned.documentId === null ? 'withFolder' : binned.documentId === documentId ? 'alone' : 'withPage'
      return { how, by: binned.actor.name, restore: binned.documentId === null ? null : restore, isRestoring }
    }
    return isAbsent ? { how: 'absent', by: null, restore: null, isRestoring: false } : null
  }, [binned, documentId, isAbsent, isRestoring, restore])
}
