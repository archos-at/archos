'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { loadPageDocument } from '../pages/lazy'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { newPageNeverOpened, newPageStarted } from '../lib/new-pages-left'
import { saveTypedAhead, sheetWritesInto } from '../lib/typed-ahead-saved'
import { newPageAsked, newPageGivenUp, newPageMade, newPageSheetLeft, useNewPageOpening } from '../pages/lib/new-page-opening'
import { pageClient, PageRequestError } from '../pages/lib/page-client'
import type { NewPage, NewPageAsked } from '@/hooks/use-new-page-offer'
import { flushSync } from 'react-dom'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { CreatePageRequest, PageView } from '@/lib/pages/page-wire'
import { UPLOAD_SCREENED_CODE } from '@/lib/upload-screening/name-stop'

export interface NewPageOptions {
  shelf: Pick<CreatePageRequest, 'scope' | 'projectId'>
  folderId: string | null
  parentId?: string
  onCreated: (page: PageView) => void
  /** The person was gone before the page was there, and had written on it. */
  onKept?: (page: PageView) => void
}

const isScreened = (error: unknown): boolean => error instanceof PageRequestError && error.status === 422 && error.code === UPLOAD_SCREENED_CODE

export function useNewPage({ shelf, folderId, parentId, onCreated, onKept }: NewPageOptions): NewPage {
  const t = useTranslations(pagesCopy)
  const [creating, setCreating] = useState(false)
  const underway = useRef(false)
  const onScreen = useRef(true)
  useEffect(() => {
    onScreen.current = true
    return () => {
      onScreen.current = false
      if (underway.current) newPageSheetLeft()
    }
  }, [])

  const create = useStableCallback(async ({ folderId: into = folderId, title }: NewPageAsked = {}): Promise<boolean> => {
    if (underway.current) return false
    underway.current = true
    setCreating(true)
    const showsSheet = title === undefined && useFilePreviewStore.getState().mode === 'modal'
    flushSync(() => newPageAsked(showsSheet ? (shelf.scope ?? 'project') : null))
    void loadPageDocument().catch(() => undefined)
    let page: PageView
    try {
      page = await pageClient.create({ ...shelf, title: title ?? t('untitled'), folderId: into, parentId })
    } catch (error) {
      newPageGivenUp()
      toast.error(t(isScreened(error) ? 'createScreened' : 'createFailed'))
      return false
    } finally {
      underway.current = false
      setCreating(false)
    }
    notifyDocumentsChanged()
    const hasLeft = !onScreen.current || (showsSheet && useNewPageOpening.getState().shownOn === null)
    if (hasLeft) {
      const typed = newPageGivenUp()
      if (title !== undefined) return true
      if (!typed.title.trim() && !typed.text?.trim()) newPageNeverOpened(page.id)
      else await saveTypedAhead(page, typed).then(onKept, () => toast.error(t('renameFailed')))
      return true
    }
    if (title === undefined) newPageStarted(page.id)
    newPageMade(page)
    if (showsSheet) sheetWritesInto(page)
    onCreated(page)
    return true
  })

  return useMemo(() => ({ creating, create }), [creating, create])
}

export const NewPageContext = createContext<NewPage | null>(null)

export function useNewPageInFolder(): NewPage | null {
  return useContext(NewPageContext)
}
