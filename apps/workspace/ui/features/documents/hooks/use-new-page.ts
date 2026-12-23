'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { loadPageDocument } from '../pages/lazy'
import { newPageAsked, newPageGivenUp, newPageMade } from '../pages/lib/new-page-opening'
import { pageClient, PageRequestError } from '../pages/lib/page-client'
import type { NewPage, NewPageAsked } from '@/hooks/use-new-page-offer'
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
}

const isScreened = (error: unknown): boolean => error instanceof PageRequestError && error.status === 422 && error.code === UPLOAD_SCREENED_CODE

export function useNewPage({ shelf, folderId, parentId, onCreated }: NewPageOptions): NewPage {
  const t = useTranslations(pagesCopy)
  const [creating, setCreating] = useState(false)
  const underway = useRef(false)
  const onScreen = useRef(true)
  useEffect(() => {
    onScreen.current = true
    return () => {
      onScreen.current = false
    }
  }, [])

  const create = useStableCallback(async ({ folderId: into = folderId, title = t('untitled') }: NewPageAsked = {}): Promise<boolean> => {
    if (underway.current) return false
    underway.current = true
    setCreating(true)
    newPageAsked()
    void loadPageDocument().catch(() => undefined)
    let page: PageView
    try {
      page = await pageClient.create({ ...shelf, title, folderId: into, parentId })
    } catch (error) {
      newPageGivenUp()
      toast.error(t(isScreened(error) ? 'createScreened' : 'createFailed'))
      return false
    } finally {
      underway.current = false
      setCreating(false)
    }
    notifyDocumentsChanged()
    if (!onScreen.current) {
      newPageGivenUp()
      return true
    }
    newPageMade(page)
    onCreated(page)
    return true
  })

  return useMemo(() => ({ creating, create }), [creating, create])
}

export const NewPageContext = createContext<NewPage | null>(null)

export function useNewPageInFolder(): NewPage | null {
  return useContext(NewPageContext)
}
