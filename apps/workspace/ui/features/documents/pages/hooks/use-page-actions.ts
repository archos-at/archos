'use client'

import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { PageView } from '@/lib/pages/page-wire'
import type { PageShelfFacts } from '@/lib/pages/shelf-facts-wire'
import { UPLOAD_SCREENED_CODE } from '@/lib/upload-screening/name-stop'
import { undoToast } from '../../lib/last-undo'
import { loadPageDocument } from '../lazy'
import { newPageMade } from '../lib/new-page-opening'
import { openPageRefreshed, typedTextSaved } from '../lib/open-pages'
import { PageRequestError, pageClient } from '../lib/page-client'
import { shelfFactsOf } from '../lib/page-place'

export type ParentPage = NonNullable<PageShelfFacts['parent']>

export interface PageActionsHost {
  readonly openMade: (page: PageView) => void
  readonly onArranged: (documentId: string, facts: PageShelfFacts) => void
}

export interface PageActions {
  readonly duplicate: () => Promise<void>
  readonly moveInto: (parent: ParentPage) => Promise<void>
  readonly takeOut: () => Promise<void>
}

const isScreened = (error: unknown): boolean => error instanceof PageRequestError && error.status === 422 && error.code === UPLOAD_SCREENED_CODE

const isInsideItself = (error: unknown): boolean =>
  error instanceof PageRequestError && error.status === 409 && (error.details as { reason?: unknown } | null | undefined)?.reason === 'inside-itself'

export function usePageActions(page: { id: string; title: string; parent: ParentPage | null }, host: PageActionsHost | undefined): PageActions {
  const t = useTranslations(pagesCopy)
  const { id, title, parent } = page
  const underway = useRef(false)
  const onScreen = useRef(true)
  useEffect(() => {
    onScreen.current = true
    return () => {
      onScreen.current = false
    }
  }, [])

  const duplicate = useStableCallback(async (): Promise<void> => {
    if (underway.current) return
    underway.current = true
    const working = toast.loading(t('own.duplicating', { title }))
    void loadPageDocument().catch(() => undefined)
    try {
      await typedTextSaved(id)
      const made = await pageClient.duplicate(id)
      notifyDocumentsChanged()
      if (!host || !onScreen.current) {
        toast.success(t('own.duplicated', { title: made.title }), { id: working })
        return
      }
      toast.dismiss(working)
      newPageMade(made)
      host.openMade(made)
    } catch (error) {
      toast.error(t(isScreened(error) ? 'own.duplicateScreened' : 'own.duplicateFailed', { title }), { id: working })
    } finally {
      underway.current = false
    }
  })

  const arrange = async (parentId: string | null): Promise<void> => {
    const arranged = await pageClient.arrange(id, { parentId })
    host?.onArranged(id, shelfFactsOf(arranged))
    notifyDocumentsChanged()
    void openPageRefreshed(id)
  }

  const place = async (into: ParentPage | null, said: string): Promise<void> => {
    if (underway.current) return
    underway.current = true
    try {
      await arrange(into?.id ?? null)
    } catch (error) {
      toast.error(t(isInsideItself(error) ? 'own.insideItself' : 'own.moveFailed', { title }))
      return
    } finally {
      underway.current = false
    }
    const back = async (): Promise<void> => {
      try {
        await arrange(parent?.id ?? null)
        toast.success(t('own.movedBack', { title }))
      } catch {
        toast.error(t('own.moveFailed', { title }))
      }
    }
    toast.success(said, undoToast(t('own.undo'), back))
  }

  const moveInto = useStableCallback((into: ParentPage) => place(into, t('own.movedInto', { title, parent: into.title })))
  const takeOut = useStableCallback(async () => {
    if (parent) await place(null, t('own.takenOut', { title, parent: parent.title }))
  })

  return { duplicate, moveInto, takeOut }
}
